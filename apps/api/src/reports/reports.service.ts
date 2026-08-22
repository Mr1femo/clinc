import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";
import { dayRangeInTimeZone, ymdInTimeZone } from "../common/org-day";

/** Operational dashboard queues — capped lists, filtered in SQL (not JS over full org). */
const QUEUE_TAKE = 50;
const DAY_TAKE = 100;

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Organization-local calendar day [start, end) in UTC instants. */
  private async orgDayRange(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    const timezone = org?.timezone || "Asia/Riyadh";
    const today = ymdInTimeZone(new Date(), timezone);
    return { timezone, today, ...dayRangeInTimeZone(today, timezone) };
  }

  async doctor(user: AuthUser) {
    const orgId = user.organizationId!;
    const { start, end } = await this.orgDayRange(orgId);
    const appointmentWhere: Prisma.AppointmentWhereInput = {
      organizationId: orgId,
      doctorId: user.id,
      startsAt: { gte: start, lt: end },
    };
    const queueWhere: Prisma.AppointmentWhereInput = {
      organizationId: orgId,
      doctorId: user.id,
      status: { in: ["ARRIVED", "IN_CONSULTATION"] },
    };
    const pendingResultsWhere: Prisma.LabResultWhereInput = {
      organizationId: orgId,
      verifiedAt: { not: null },
      labOrder: { clinicalOrder: { orderingDoctorId: user.id } },
      createdAt: { gte: start, lt: end },
    };
    const pendingOrdersWhere: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderingDoctorId: user.id,
      status: { in: ["PENDING", "ACCEPTED", "IN_PROGRESS"] },
    };

    const [
      appointments,
      appointmentCount,
      queue,
      queueCount,
      pendingResults,
      pendingResultsCount,
      pendingOrders,
      pendingOrdersCount,
    ] = await Promise.all([
      this.prisma.appointment.findMany({
        where: appointmentWhere,
        include: { patient: true, department: true, encounter: true },
        orderBy: { startsAt: "asc" },
        take: DAY_TAKE,
      }),
      this.prisma.appointment.count({ where: appointmentWhere }),
      this.prisma.appointment.findMany({
        where: queueWhere,
        include: { patient: true },
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.appointment.count({ where: queueWhere }),
      this.prisma.labResult.findMany({
        where: pendingResultsWhere,
        include: { patient: true, items: true },
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labResult.count({ where: pendingResultsWhere }),
      this.prisma.clinicalOrder.findMany({
        where: pendingOrdersWhere,
        include: { patient: true, items: true },
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.clinicalOrder.count({ where: pendingOrdersWhere }),
    ]);
    return {
      appointments,
      appointmentCount,
      queue,
      queueCount,
      pendingResults,
      pendingResultsCount,
      pendingOrders,
      pendingOrdersCount,
    };
  }

  async lab(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: { include: { patient: true, items: true } },
      results: true,
      samples: true,
    } as const;
    const newWhere: Prisma.LabOrderWhereInput = { organizationId: orgId, substate: "NEW" };
    const samplesWhere: Prisma.LabOrderWhereInput = { organizationId: orgId, substate: "ACCEPTED" };
    const inProgressWhere: Prisma.LabOrderWhereInput = {
      organizationId: orgId,
      substate: { in: ["SAMPLE_COLLECTED", "PROCESSING"] },
    };
    const awaitWhere: Prisma.LabOrderWhereInput = { organizationId: orgId, substate: "RESULT_ENTERED" };

    const [
      newOrders,
      newOrdersCount,
      samplesWaiting,
      samplesWaitingCount,
      inProgress,
      inProgressCount,
      awaitingVerification,
      awaitingVerificationCount,
    ] = await Promise.all([
      this.prisma.labOrder.findMany({
        where: newWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.count({ where: newWhere }),
      this.prisma.labOrder.findMany({
        where: samplesWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.count({ where: samplesWhere }),
      this.prisma.labOrder.findMany({
        where: inProgressWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.count({ where: inProgressWhere }),
      this.prisma.labOrder.findMany({
        where: awaitWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.labOrder.count({ where: awaitWhere }),
    ]);
    return {
      newOrders,
      newOrdersCount,
      samplesWaiting,
      samplesWaitingCount,
      inProgress,
      inProgressCount,
      awaitingVerification,
      awaitingVerificationCount,
    };
  }

  async pharmacy(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = { clinicalOrder: { include: { patient: true } }, items: true } as const;
    const soon = new Date();
    soon.setDate(soon.getDate() + 30);
    const pendingWhere: Prisma.PharmacyOrderWhereInput = { organizationId: orgId, substate: "PENDING_PHARMACY" };
    const processingWhere: Prisma.PharmacyOrderWhereInput = { organizationId: orgId, substate: "PROCESSING" };
    const dispensedWhere: Prisma.PharmacyOrderWhereInput = {
      organizationId: orgId,
      substate: { in: ["PARTIALLY_DISPENSED", "FULLY_DISPENSED"] },
    };

    const [pending, pendingCount, processing, processingCount, dispensed, dispensedCount, lowStockIds, expiring] =
      await Promise.all([
        this.prisma.pharmacyOrder.findMany({
          where: pendingWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.pharmacyOrder.count({ where: pendingWhere }),
        this.prisma.pharmacyOrder.findMany({
          where: processingWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.pharmacyOrder.count({ where: processingWhere }),
        this.prisma.pharmacyOrder.findMany({
          where: dispensedWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.pharmacyOrder.count({ where: dispensedWhere }),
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
      pendingCount,
      processing,
      processingCount,
      dispensed,
      dispensedCount,
      lowStock,
      lowStockCount: lowStock.length,
      expiring: expiring.map((l) => ({ ...l, medication: l.medication })),
      expiringCount: expiring.length,
    };
  }

  async nursing(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: { include: { patient: true, items: true } },
      records: true,
    } as const;
    const waitingWhere: Prisma.NursingOrderWhereInput = {
      organizationId: orgId,
      substate: { in: ["PENDING", "ACCEPTED"] },
    };
    const inProgressWhere: Prisma.NursingOrderWhereInput = { organizationId: orgId, substate: "IN_PROGRESS" };
    const completedWhere: Prisma.NursingOrderWhereInput = { organizationId: orgId, substate: "COMPLETED" };

    const [waiting, waitingCount, inProgress, inProgressCount, completed, completedCount] = await Promise.all([
      this.prisma.nursingOrder.findMany({
        where: waitingWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.nursingOrder.count({ where: waitingWhere }),
      this.prisma.nursingOrder.findMany({
        where: inProgressWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.nursingOrder.count({ where: inProgressWhere }),
      this.prisma.nursingOrder.findMany({
        where: completedWhere,
        include,
        orderBy: { createdAt: "desc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.nursingOrder.count({ where: completedWhere }),
    ]);
    return { waiting, waitingCount, inProgress, inProgressCount, completed, completedCount };
  }

  async radiology(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: {
        include: {
          patient: true,
          items: true,
          orderingDoctor: { omit: { passwordHash: true as const } },
        },
      },
      studyRecords: true,
    } as const;
    const pendingWhere: Prisma.RadiologyOrderWhereInput = { organizationId: orgId, substate: "PENDING" };
    const acceptedWhere: Prisma.RadiologyOrderWhereInput = { organizationId: orgId, substate: "ACCEPTED" };
    const inProgressWhere: Prisma.RadiologyOrderWhereInput = { organizationId: orgId, substate: "IN_PROGRESS" };
    const completedWhere: Prisma.RadiologyOrderWhereInput = { organizationId: orgId, substate: "COMPLETED" };

    const [pending, pendingCount, accepted, acceptedCount, inProgress, inProgressCount, completed, completedCount] =
      await Promise.all([
        this.prisma.radiologyOrder.findMany({
          where: pendingWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.radiologyOrder.count({ where: pendingWhere }),
        this.prisma.radiologyOrder.findMany({
          where: acceptedWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.radiologyOrder.count({ where: acceptedWhere }),
        this.prisma.radiologyOrder.findMany({
          where: inProgressWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.radiologyOrder.count({ where: inProgressWhere }),
        this.prisma.radiologyOrder.findMany({
          where: completedWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.radiologyOrder.count({ where: completedWhere }),
      ]);
    return {
      pending,
      pendingCount,
      accepted,
      acceptedCount,
      inProgress,
      inProgressCount,
      completed,
      completedCount,
    };
  }

  async referrals(user: AuthUser) {
    const orgId = user.organizationId!;
    const include = {
      clinicalOrder: { include: { patient: true, items: true, orderingDoctor: { omit: { passwordHash: true as const } } } },
      targetDoctor: { omit: { passwordHash: true as const } },
      targetDepartment: true,
    } as const;
    const pendingWhere: Prisma.ReferralOrderWhereInput = { organizationId: orgId, substate: "PENDING" };
    const acceptedWhere: Prisma.ReferralOrderWhereInput = { organizationId: orgId, substate: "ACCEPTED" };
    const inProgressWhere: Prisma.ReferralOrderWhereInput = { organizationId: orgId, substate: "IN_PROGRESS" };
    const completedWhere: Prisma.ReferralOrderWhereInput = { organizationId: orgId, substate: "COMPLETED" };

    const [pending, pendingCount, accepted, acceptedCount, inProgress, inProgressCount, completed, completedCount] =
      await Promise.all([
        this.prisma.referralOrder.findMany({
          where: pendingWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.referralOrder.count({ where: pendingWhere }),
        this.prisma.referralOrder.findMany({
          where: acceptedWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.referralOrder.count({ where: acceptedWhere }),
        this.prisma.referralOrder.findMany({
          where: inProgressWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.referralOrder.count({ where: inProgressWhere }),
        this.prisma.referralOrder.findMany({
          where: completedWhere,
          include,
          orderBy: { createdAt: "desc" },
          take: QUEUE_TAKE,
        }),
        this.prisma.referralOrder.count({ where: completedWhere }),
      ]);
    return {
      pending,
      pendingCount,
      accepted,
      acceptedCount,
      inProgress,
      inProgressCount,
      completed,
      completedCount,
    };
  }

  async admin(user: AuthUser) {
    const orgId = user.organizationId!;
    const { start, end } = await this.orgDayRange(orgId);
    const day = { gte: start, lt: end };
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
      this.prisma.patient.count({ where: { organizationId: orgId, createdAt: day } }),
      this.prisma.encounter.count({ where: { organizationId: orgId, startedAt: day } }),
      this.prisma.user.count({
        where: { organizationId: orgId, userRoles: { some: { role: { key: "DOCTOR" } } } },
      }),
      this.prisma.department.count({ where: { organizationId: orgId, isActive: true } }),
      this.prisma.labOrder.count({ where: { organizationId: orgId, createdAt: day } }),
      this.prisma.pharmacyOrder.count({
        where: { organizationId: orgId, createdAt: day },
      }),
      this.prisma.nursingOrder.count({
        where: { organizationId: orgId, createdAt: day },
      }),
      this.prisma.invoice.aggregate({
        where: { organizationId: orgId, createdAt: day },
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
    const { start, end } = await this.orgDayRange(orgId);
    const include = {
      patient: true,
      doctor: { omit: { passwordHash: true as const } },
      department: true,
      encounter: true,
    };
    const dayAppt: Prisma.AppointmentWhereInput = { organizationId: orgId, startsAt: { gte: start, lt: end } };
    const queueWhere: Prisma.AppointmentWhereInput = {
      ...dayAppt,
      status: { in: ["ARRIVED", "IN_CONSULTATION"] },
    };
    const bookedWhere: Prisma.AppointmentWhereInput = { ...dayAppt, status: "BOOKED" };

    const [appointments, appointmentCount, queue, queueCount, booked, bookedCount] = await Promise.all([
      this.prisma.appointment.findMany({
        where: dayAppt,
        include,
        orderBy: { startsAt: "asc" },
        take: DAY_TAKE,
      }),
      this.prisma.appointment.count({ where: dayAppt }),
      this.prisma.appointment.findMany({
        where: queueWhere,
        include,
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.appointment.count({ where: queueWhere }),
      this.prisma.appointment.findMany({
        where: bookedWhere,
        include,
        orderBy: { startsAt: "asc" },
        take: QUEUE_TAKE,
      }),
      this.prisma.appointment.count({ where: bookedWhere }),
    ]);
    return { appointments, appointmentCount, queue, queueCount, booked, bookedCount };
  }

  async financial(user: AuthUser) {
    const stats = await this.admin(user);
    return { revenue: stats.revenue, invoiced: stats.invoiced, invoiceCount: stats.invoiceCount };
  }
}
