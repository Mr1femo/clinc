import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async doctor(user: AuthUser) {
    const orgId = user.organizationId!;
    const start = startOfDay();
    const [appointments, queue, pendingResults, pendingOrders] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, doctorId: user.id, startsAt: { gte: start } },
        include: { patient: true, department: true, encounter: true },
        orderBy: { startsAt: "asc" },
      }),
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, doctorId: user.id, status: { in: ["ARRIVED", "IN_CONSULTATION"] } },
        include: { patient: true },
      }),
      this.prisma.labResult.findMany({
        where: {
          organizationId: orgId,
          verifiedAt: { not: null },
          labOrder: { clinicalOrder: { orderingDoctorId: user.id } },
          createdAt: { gte: start },
        },
        include: { patient: true, items: true },
      }),
      this.prisma.clinicalOrder.findMany({
        where: { organizationId: orgId, orderingDoctorId: user.id, status: { in: ["PENDING", "ACCEPTED", "IN_PROGRESS"] } },
        include: { patient: true, items: true },
      }),
    ]);
    return { appointments, queue, pendingResults, pendingOrders };
  }

  async lab(user: AuthUser) {
    const orgId = user.organizationId!;
    const orders = await this.prisma.labOrder.findMany({
      where: { organizationId: orgId },
      include: { clinicalOrder: { include: { patient: true, items: true } }, results: true, samples: true },
    });
    return {
      newOrders: orders.filter((o) => o.substate === "NEW"),
      samplesWaiting: orders.filter((o) => o.substate === "ACCEPTED"),
      inProgress: orders.filter((o) => ["SAMPLE_COLLECTED", "PROCESSING"].includes(o.substate)),
      awaitingVerification: orders.filter((o) => o.substate === "RESULT_ENTERED"),
    };
  }

  async pharmacy(user: AuthUser) {
    const orgId = user.organizationId!;
    const orders = await this.prisma.pharmacyOrder.findMany({
      where: { clinicalOrder: { organizationId: orgId } },
      include: { clinicalOrder: { include: { patient: true } }, items: true },
    });
    const meds = await this.prisma.medication.findMany({
      where: { organizationId: orgId },
      include: { lots: true },
    });
    const soon = new Date();
    soon.setDate(soon.getDate() + 30);
    return {
      pending: orders.filter((o) => o.substate === "PENDING_PHARMACY"),
      processing: orders.filter((o) => o.substate === "PROCESSING"),
      dispensed: orders.filter((o) => ["PARTIALLY_DISPENSED", "FULLY_DISPENSED"].includes(o.substate)),
      lowStock: meds.filter((m) => m.lots.reduce((s, l) => s + l.quantity, 0) <= m.lowStockThreshold),
      expiring: meds.flatMap((m) =>
        m.lots.filter((l) => l.expiryDate <= soon && l.quantity > 0).map((l) => ({ ...l, medication: m })),
      ),
    };
  }

  async nursing(user: AuthUser) {
    const orgId = user.organizationId!;
    const orders = await this.prisma.nursingOrder.findMany({
      where: { clinicalOrder: { organizationId: orgId } },
      include: { clinicalOrder: { include: { patient: true, items: true } }, records: true },
    });
    return {
      waiting: orders.filter((o) => ["PENDING", "ACCEPTED"].includes(o.substate)),
      inProgress: orders.filter((o) => o.substate === "IN_PROGRESS"),
      completed: orders.filter((o) => o.substate === "COMPLETED"),
    };
  }

  async admin(user: AuthUser) {
    const orgId = user.organizationId!;
    const start = startOfDay();
    const [
      patientsToday,
      visits,
      doctors,
      departments,
      labOrders,
      rxOrders,
      nurOrders,
      invoices,
    ] = await Promise.all([
      this.prisma.patient.count({ where: { organizationId: orgId, createdAt: { gte: start } } }),
      this.prisma.encounter.count({ where: { organizationId: orgId, startedAt: { gte: start } } }),
      this.prisma.user.count({
        where: { organizationId: orgId, userRoles: { some: { role: { key: "DOCTOR" } } } },
      }),
      this.prisma.department.count({ where: { organizationId: orgId, isActive: true } }),
      this.prisma.labOrder.count({ where: { organizationId: orgId, createdAt: { gte: start } } }),
      this.prisma.pharmacyOrder.count({ where: { clinicalOrder: { organizationId: orgId, createdAt: { gte: start } } } }),
      this.prisma.nursingOrder.count({ where: { clinicalOrder: { organizationId: orgId, createdAt: { gte: start } } } }),
      this.prisma.invoice.findMany({ where: { organizationId: orgId, createdAt: { gte: start } } }),
    ]);
    const revenue = invoices.reduce((s, i) => s + Number(i.paid), 0);
    const invoiced = invoices.reduce((s, i) => s + Number(i.total), 0);
    return {
      patientsToday,
      visits,
      doctors,
      departments,
      laboratoryActivity: labOrders,
      pharmacyActivity: rxOrders,
      nursingActivity: nurOrders,
      revenue,
      invoiced,
      invoiceCount: invoices.length,
    };
  }

  async reception(user: AuthUser) {
    const appointments = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId!, startsAt: { gte: startOfDay() } },
      include: { patient: true, doctor: { omit: { passwordHash: true } }, department: true, encounter: true },
      orderBy: { startsAt: "asc" },
    });
    return {
      appointments,
      queue: appointments.filter((a) => ["ARRIVED", "IN_CONSULTATION"].includes(a.status)),
      booked: appointments.filter((a) => a.status === "BOOKED"),
    };
  }

  async financial(user: AuthUser) {
    const stats = await this.admin(user);
    return { revenue: stats.revenue, invoiced: stats.invoiced, invoiceCount: stats.invoiceCount };
  }
}
