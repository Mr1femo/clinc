import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";
import { dayRangeInTimeZone, ymdInTimeZone } from "../common/org-day";

/** Operational dashboard queues — capped lists, filtered in SQL (not JS over full org). */
const QUEUE_TAKE = 50;
const DAY_TAKE = 100;

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private async orgDayStart(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    const timezone = org?.timezone || "Asia/Riyadh";
    const today = ymdInTimeZone(new Date(), timezone);
    return dayRangeInTimeZone(today, timezone).start;
  }

  async doctor(user: AuthUser) {
    const orgId = user.organizationId!;
    const start = await this.orgDayStart(orgId);
    const [appointments, queue, pendingResults, pendingOrders] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, doctorId: user.id, startsAt: { gte: start } },
        include: { patient: true, department: true, encounter: true },
        orderBy: { startsAt: "asc" },
        take: DAY_TAKE,
      }),
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, doctorId: user.id, status: { in: ["ARRIVED", "IN_CONSULTATION"] } },
        include: { patient: true },
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labResult.findMany({
        where: {
          organizationId: orgId,
          verifiedAt: { not: null },
          labOrder: { clinicalOrder: { orderingDoctorId: user.id } },
          createdAt: { gte: start },
        },
        include: { patient: true, items: true },
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.clinicalOrder.findMany({
        where: {
          organizationId: orgId,
          orderingDoctorId: user.id,
          status: { in: ["PENDING", "ACCEPTED", "IN_PROGRESS"] },
        },
        include: { patient: true, items: true },
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
    ]);
    return { appointments, queue, pendingResults, pendingOrders };
  }

  async lab(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: { include: { patient: true, items: true } },
      results: true,
      samples: true,
    } as const;
    const [newOrders, samplesWaiting, inProgress, awaitingVerification] = await Promise.all([
      this.prisma.labOrder.findMany({
        where: { organizationId: orgId, substate: "NEW" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.findMany({
        where: { organizationId: orgId, substate: "ACCEPTED" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.findMany({
        where: { organizationId: orgId, substate: { in: ["SAMPLE_COLLECTED", "PROCESSING"] } },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.findMany({
        where: { organizationId: orgId, substate: "RESULT_ENTERED" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
    ]);
    return { newOrders, samplesWaiting, inProgress, awaitingVerification };
  }

  async pharmacy(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = { clinicalOrder: { include: { patient: true } }, items: true } as const;
    const soon = new Date();
    soon.setDate(soon.getDate() + 30);

    const [pending, processing, dispensed, lowStockIds, expiring] = await Promise.all([
      this.prisma.pharmacyOrder.findMany({
        where: { organizationId: orgId, substate: "PENDING_PHARMACY" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.pharmacyOrder.findMany({
        where: { organizationId: orgId, substate: "PROCESSING" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.pharmacyOrder.findMany({
        where: {
          organizationId: orgId,
          substate: { in: ["PARTIALLY_DISPENSED", "FULLY_DISPENSED"] },
        },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT m.id
        FROM "Medication" m
        LEFT JOIN "InventoryLot" l ON l."medicationId" = m.id
        WHERE m."organizationId" = ${orgId}
        GROUP BY m.id, m."lowStockThreshold"
        HAVING COALESCE(SUM(l.quantity), 0) <= m."lowStockThreshold"
        LIMIT ${QUEUE_TAKE}
      `,
      this.prisma.inventoryLot.findMany({
        where: {
          quantity: { gt: 0 },
          expiryDate: { lte: soon },
          medication: { organizationId: orgId },
        },
        include: { medication: true },
        orderBy: { expiryDate: "asc" },
        take: QUEUE_TAKE,
      }),
    ]);

    const lowStock =
      lowStockIds.length === 0
        ? []
        : await this.prisma.medication.findMany({
            where: { id: { in: lowStockIds.map((r) => r.id) }, organizationId: orgId },
            include: { lots: true },
          });

    return {
      pending,
      processing,
      dispensed,
      lowStock,
      expiring: expiring.map((l) => ({ ...l, medication: l.medication })),
    };
  }

  async nursing(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: { include: { patient: true, items: true } },
      records: true,
    } as const;
    const [waiting, inProgress, completed] = await Promise.all([
      this.prisma.nursingOrder.findMany({
        where: { organizationId: orgId, substate: { in: ["PENDING", "ACCEPTED"] } },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.nursingOrder.findMany({
        where: { organizationId: orgId, substate: "IN_PROGRESS" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.nursingOrder.findMany({
        where: { organizationId: orgId, substate: "COMPLETED" },
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
    ]);
    return { waiting, inProgress, completed };
  }

  async admin(user: AuthUser) {
    const orgId = user.organizationId!;
    const start = await this.orgDayStart(orgId);
    const [
      patientsToday,
      visits,
      doctors,
      departments,
      labOrders,
      rxOrders,
      nurOrders,
      invoiceAgg,
    ] = await Promise.all([
      this.prisma.patient.count({ where: { organizationId: orgId, createdAt: { gte: start } } }),
      this.prisma.encounter.count({ where: { organizationId: orgId, startedAt: { gte: start } } }),
      this.prisma.user.count({
        where: { organizationId: orgId, userRoles: { some: { role: { key: "DOCTOR" } } } },
      }),
      this.prisma.department.count({ where: { organizationId: orgId, isActive: true } }),
      this.prisma.labOrder.count({ where: { organizationId: orgId, createdAt: { gte: start } } }),
      this.prisma.pharmacyOrder.count({
        where: { organizationId: orgId, createdAt: { gte: start } },
      }),
      this.prisma.nursingOrder.count({
        where: { organizationId: orgId, createdAt: { gte: start } },
      }),
      this.prisma.invoice.aggregate({
        where: { organizationId: orgId, createdAt: { gte: start } },
        _sum: { paid: true, total: true },
        _count: { _all: true },
      }),
    ]);
    return {
      patientsToday,
      visits,
      doctors,
      departments,
      laboratoryActivity: labOrders,
      pharmacyActivity: rxOrders,
      nursingActivity: nurOrders,
      revenue: Number(invoiceAgg._sum.paid ?? 0),
      invoiced: Number(invoiceAgg._sum.total ?? 0),
      invoiceCount: invoiceAgg._count._all,
    };
  }

  async reception(user: AuthUser) {
    const orgId = user.organizationId!;
    const start = await this.orgDayStart(orgId);
    const include = {
      patient: true,
      doctor: { omit: { passwordHash: true as const } },
      department: true,
      encounter: true,
    };
    const [appointments, queue, booked] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, startsAt: { gte: start } },
        include,
        orderBy: { startsAt: "asc" },
        take: DAY_TAKE,
      }),
      this.prisma.appointment.findMany({
        where: {
          organizationId: orgId,
          startsAt: { gte: start },
          status: { in: ["ARRIVED", "IN_CONSULTATION"] },
        },
        include,
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.appointment.findMany({
        where: { organizationId: orgId, startsAt: { gte: start }, status: "BOOKED" },
        include,
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
    ]);
    return { appointments, queue, booked };
  }

  async financial(user: AuthUser) {
    const stats = await this.admin(user);
    return { revenue: stats.revenue, invoiced: stats.invoiced, invoiceCount: stats.invoiceCount };
  }
}
