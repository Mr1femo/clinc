import { ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser, hasPermission } from "../common/auth/auth-user";
import { PERMISSIONS } from "@mcos/shared";
import { ymdInTimeZone } from "../common/org-day";
import {
  previousEqualRange,
  rangePayload,
  resolveReportRange,
  ResolvedReportRange,
} from "./report-range";
import { ReportRangeQueryDto } from "./report-range.dto";

type CountMap = Record<string, number>;

function toCountMap<T extends string>(rows: { key: T; _count: { _all: number } }[], keys: T[]): CountMap {
  const map: CountMap = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const row of rows) map[row.key] = row._count._all;
  return map;
}

function sumMap(map: CountMap, keys: string[]) {
  return keys.reduce((s, k) => s + (map[k] ?? 0), 0);
}

@Injectable()
export class ReportsAggregateService {
  constructor(private readonly prisma: PrismaService) {}

  private assertOrg(user: AuthUser) {
    if (!user.organizationId) throw new ForbiddenException("Organization required");
    return user.organizationId;
  }

  private async orgTimezone(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    return org?.timezone || "Asia/Riyadh";
  }

  async resolve(user: AuthUser, query: ReportRangeQueryDto) {
    const orgId = this.assertOrg(user);
    const timezone = await this.orgTimezone(orgId);
    const range = resolveReportRange({
      timezone,
      preset: query.preset,
      from: query.from,
      to: query.to,
    });
    return { orgId, range };
  }

  /** Org-wide management dashboard (aggregate only). */
  async dashboard(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG]);
    const { orgId, range } = await this.resolve(user, query);
    const [patients, appointments, encounters, orders, laboratory, pharmacy, nursing, radiology, referrals] =
      await Promise.all([
        this.patientMetrics(orgId, range),
        this.appointmentMetrics(orgId, range),
        this.encounterMetrics(orgId, range),
        this.orderMetrics(orgId, range),
        this.labMetrics(orgId, range),
        this.pharmacyMetrics(orgId, range),
        this.nursingMetrics(orgId, range),
        this.radiologyMetrics(orgId, range),
        this.referralMetrics(orgId, range),
      ]);

    return {
      range: rangePayload(range),
      summary: {
        patients: patients.summary,
        appointments: appointments.summary,
        encounters: encounters.summary,
        orders: orders.summary,
        laboratory: laboratory.summary,
        pharmacy: pharmacy.summary,
        nursing: nursing.summary,
        radiology: radiology.summary,
        referrals: referrals.summary,
      },
      breakdown: {
        appointmentsByStatus: appointments.breakdown,
        encountersByStatus: encounters.breakdown,
        encountersByDoctor: encounters.byDoctor,
        encountersByDepartment: encounters.byDepartment,
        ordersByType: orders.byType,
        ordersByStatus: orders.byStatus,
        ordersByPriority: orders.byPriority,
        laboratoryBySubstate: laboratory.breakdown,
        pharmacyBySubstate: pharmacy.breakdown,
        nursingBySubstate: nursing.breakdown,
        radiologyBySubstate: radiology.breakdown,
        referralsBySubstate: referrals.breakdown,
        referralsByDestination: referrals.byDestination,
      },
      trend: {
        patients: patients.trend,
        appointments: appointments.trend,
      },
    };
  }

  async patients(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.patientMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, trend: data.trend };
  }

  async appointments(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_FRONTDESK]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.appointmentMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, breakdown: data.breakdown, trend: data.trend };
  }

  async encounters(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_OWN]);
    const { orgId, range } = await this.resolve(user, query);
    const doctorId = hasPermission(user, PERMISSIONS.REPORT_ORG) ? undefined : user.id;
    const data = await this.encounterMetrics(orgId, range, doctorId);
    return {
      range: rangePayload(range),
      summary: data.summary,
      breakdown: data.breakdown,
      byDoctor: data.byDoctor,
      byDepartment: data.byDepartment,
    };
  }

  async orders(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_OWN]);
    const { orgId, range } = await this.resolve(user, query);
    const doctorId = hasPermission(user, PERMISSIONS.REPORT_ORG) ? undefined : user.id;
    const data = await this.orderMetrics(orgId, range, doctorId);
    return {
      range: rangePayload(range),
      summary: data.summary,
      byType: data.byType,
      byStatus: data.byStatus,
      byPriority: data.byPriority,
    };
  }

  async laboratory(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.LAB_QUEUE]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.labMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, breakdown: data.breakdown };
  }

  async pharmacy(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.PHARMACY_QUEUE]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.pharmacyMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, breakdown: data.breakdown };
  }

  async nursing(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.NURSING_QUEUE]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.nursingMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, breakdown: data.breakdown };
  }

  async radiology(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.RADIOLOGY_QUEUE]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.radiologyMetrics(orgId, range);
    return { range: rangePayload(range), summary: data.summary, breakdown: data.breakdown };
  }

  async referrals(user: AuthUser, query: ReportRangeQueryDto) {
    this.requireAny(user, [PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.REFERRAL_QUEUE]);
    const { orgId, range } = await this.resolve(user, query);
    const data = await this.referralMetrics(orgId, range);
    return {
      range: rangePayload(range),
      summary: data.summary,
      breakdown: data.breakdown,
      byDestination: data.byDestination,
    };
  }

  private requireAny(user: AuthUser, perms: string[]) {
    if (!perms.some((p) => hasPermission(user, p))) {
      throw new ForbiddenException("Insufficient permissions");
    }
  }

  private async patientMetrics(orgId: string, range: ResolvedReportRange) {
    const prev = previousEqualRange(range);
    const [active, archived, inactive, newInRange, newPrev, trendRows] = await Promise.all([
      this.prisma.patient.count({ where: { organizationId: orgId, status: "ACTIVE" } }),
      this.prisma.patient.count({ where: { organizationId: orgId, status: "ARCHIVED" } }),
      this.prisma.patient.count({ where: { organizationId: orgId, status: "INACTIVE" } }),
      this.prisma.patient.count({
        where: { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } },
      }),
      this.prisma.patient.count({
        where: { organizationId: orgId, createdAt: { gte: prev.from, lt: prev.to } },
      }),
      this.prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS day,
               COUNT(*)::bigint AS count
        FROM "Patient"
        WHERE "organizationId" = ${orgId}
          AND "createdAt" >= ${range.from}
          AND "createdAt" < ${range.to}
        GROUP BY 1
        ORDER BY 1
      `,
    ]);

    const growthPercent =
      newPrev === 0 ? (newInRange > 0 ? 100 : 0) : Math.round(((newInRange - newPrev) / newPrev) * 1000) / 10;

    return {
      summary: {
        totalActive: active,
        archived: archived,
        inactive,
        newPatients: newInRange,
        previousPeriodNew: newPrev,
        growthPercent,
      },
      trend: trendRows.map((r) => ({ date: r.day, count: Number(r.count) })),
    };
  }

  private async appointmentMetrics(orgId: string, range: ResolvedReportRange) {
    const grouped = await this.prisma.appointment.groupBy({
      by: ["status"],
      where: { organizationId: orgId, startsAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    });
    const statuses = ["BOOKED", "ARRIVED", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
    const breakdown = toCountMap(
      grouped.map((g) => ({ key: g.status, _count: g._count })),
      [...statuses],
    );
    const total = sumMap(breakdown, [...statuses]);

    const trendRows = await this.prisma.$queryRaw<{ day: string; count: bigint }[]>`
      SELECT to_char(("startsAt" AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS day,
             COUNT(*)::bigint AS count
      FROM "Appointment"
      WHERE "organizationId" = ${orgId}
        AND "startsAt" >= ${range.from}
        AND "startsAt" < ${range.to}
      GROUP BY 1
      ORDER BY 1
    `;

    return {
      summary: {
        total,
        booked: breakdown.BOOKED,
        arrived: breakdown.ARRIVED,
        inConsultation: breakdown.IN_CONSULTATION,
        completed: breakdown.COMPLETED,
        cancelled: breakdown.CANCELLED,
        noShow: breakdown.NO_SHOW,
      },
      breakdown: statuses.map((status) => ({ status, count: breakdown[status] })),
      trend: trendRows.map((r) => ({ date: r.day, count: Number(r.count) })),
    };
  }

  private async encounterMetrics(orgId: string, range: ResolvedReportRange, doctorId?: string) {
    const where: Prisma.EncounterWhereInput = {
      organizationId: orgId,
      startedAt: { gte: range.from, lt: range.to },
      ...(doctorId ? { doctorId } : {}),
    };
    const [grouped, byDoctorRaw, byDeptRaw] = await Promise.all([
      this.prisma.encounter.groupBy({ by: ["status"], where, _count: { _all: true } }),
      this.prisma.encounter.groupBy({
        by: ["doctorId"],
        where,
        _count: { _all: true },
        orderBy: { _count: { doctorId: "desc" } },
        take: 20,
      }),
      this.prisma.encounter.groupBy({
        by: ["departmentId"],
        where,
        _count: { _all: true },
        orderBy: { _count: { departmentId: "desc" } },
        take: 20,
      }),
    ]);

    const statuses = ["OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"] as const;
    const byStatus = toCountMap(
      grouped.map((g) => ({ key: g.status, _count: g._count })),
      [...statuses],
    );
    const total = sumMap(byStatus, [...statuses]);

    const doctorIds = byDoctorRaw.map((r) => r.doctorId);
    const deptIds = byDeptRaw.map((r) => r.departmentId);
    const [doctors, departments] = await Promise.all([
      doctorIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: doctorIds }, organizationId: orgId },
            select: { id: true, fullNameAr: true, fullNameEn: true },
          })
        : Promise.resolve([]),
      deptIds.length
        ? this.prisma.department.findMany({
            where: { id: { in: deptIds }, organizationId: orgId },
            select: { id: true, nameAr: true, nameEn: true },
          })
        : Promise.resolve([]),
    ]);
    const doctorMap = Object.fromEntries(doctors.map((d) => [d.id, d]));
    const deptMap = Object.fromEntries(departments.map((d) => [d.id, d]));

    return {
      summary: {
        total,
        open: byStatus.OPEN + byStatus.IN_PROGRESS,
        completed: byStatus.CLOSED,
        cancelled: byStatus.CANCELLED,
      },
      breakdown: statuses.map((status) => ({ status, count: byStatus[status] })),
      byDoctor: byDoctorRaw.map((r) => ({
        doctorId: r.doctorId,
        nameAr: doctorMap[r.doctorId]?.fullNameAr ?? null,
        nameEn: doctorMap[r.doctorId]?.fullNameEn ?? null,
        count: r._count._all,
      })),
      byDepartment: byDeptRaw.map((r) => ({
        departmentId: r.departmentId,
        nameAr: deptMap[r.departmentId]?.nameAr ?? null,
        nameEn: deptMap[r.departmentId]?.nameEn ?? null,
        count: r._count._all,
      })),
    };
  }

  private async orderMetrics(orgId: string, range: ResolvedReportRange, doctorId?: string) {
    const where: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      createdAt: { gte: range.from, lt: range.to },
      ...(doctorId ? { orderingDoctorId: doctorId } : {}),
    };
    const [byTypeRaw, byStatusRaw, byPriorityRaw, total] = await Promise.all([
      this.prisma.clinicalOrder.groupBy({ by: ["orderType"], where, _count: { _all: true } }),
      this.prisma.clinicalOrder.groupBy({ by: ["status"], where, _count: { _all: true } }),
      this.prisma.clinicalOrder.groupBy({ by: ["priority"], where, _count: { _all: true } }),
      this.prisma.clinicalOrder.count({ where }),
    ]);

    return {
      summary: { total },
      byType: byTypeRaw.map((r) => ({ type: r.orderType, count: r._count._all })),
      byStatus: byStatusRaw.map((r) => ({ status: r.status, count: r._count._all })),
      byPriority: byPriorityRaw.map((r) => ({ priority: r.priority, count: r._count._all })),
    };
  }

  private async labMetrics(orgId: string, range: ResolvedReportRange) {
    const grouped = await this.prisma.labOrder.groupBy({
      by: ["substate"],
      where: { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    });
    const keys = [
      "NEW",
      "ACCEPTED",
      "SAMPLE_COLLECTED",
      "PROCESSING",
      "RESULT_ENTERED",
      "VERIFIED",
      "CANCELLED",
      "REJECTED",
    ] as const;
    const map = toCountMap(
      grouped.map((g) => ({ key: g.substate, _count: g._count })),
      [...keys],
    );
    const total = sumMap(map, [...keys]);
    return {
      summary: {
        total,
        pending: map.NEW + map.ACCEPTED,
        processing: map.SAMPLE_COLLECTED + map.PROCESSING + map.RESULT_ENTERED,
        verified: map.VERIFIED,
        completed: map.VERIFIED,
      },
      breakdown: keys.map((substate) => ({ substate, count: map[substate] })),
    };
  }

  private async pharmacyMetrics(orgId: string, range: ResolvedReportRange) {
    const grouped = await this.prisma.pharmacyOrder.groupBy({
      by: ["substate"],
      where: { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    });
    const keys = [
      "PENDING_PHARMACY",
      "PROCESSING",
      "PARTIALLY_DISPENSED",
      "FULLY_DISPENSED",
      "CANCELLED",
      "REJECTED",
    ] as const;
    const map = toCountMap(
      grouped.map((g) => ({ key: g.substate, _count: g._count })),
      [...keys],
    );
    return {
      summary: {
        total: sumMap(map, [...keys]),
        prescriptions: sumMap(map, [...keys]),
        processing: map.PENDING_PHARMACY + map.PROCESSING,
        partialDispense: map.PARTIALLY_DISPENSED,
        fullyDispensed: map.FULLY_DISPENSED,
      },
      breakdown: keys.map((substate) => ({ substate, count: map[substate] })),
    };
  }

  private async nursingMetrics(orgId: string, range: ResolvedReportRange) {
    const grouped = await this.prisma.nursingOrder.groupBy({
      by: ["substate"],
      where: { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    });
    const keys = ["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"] as const;
    const map = toCountMap(
      grouped.map((g) => ({ key: g.substate, _count: g._count })),
      [...keys],
    );
    return {
      summary: {
        total: sumMap(map, [...keys]),
        orders: sumMap(map, [...keys]),
        pendingProcedures: map.PENDING + map.ACCEPTED + map.IN_PROGRESS,
        completedProcedures: map.COMPLETED,
      },
      breakdown: keys.map((substate) => ({ substate, count: map[substate] })),
    };
  }

  private async radiologyMetrics(orgId: string, range: ResolvedReportRange) {
    const grouped = await this.prisma.radiologyOrder.groupBy({
      by: ["substate"],
      where: { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    });
    const keys = ["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"] as const;
    const map = toCountMap(
      grouped.map((g) => ({ key: g.substate, _count: g._count })),
      [...keys],
    );
    return {
      summary: {
        total: sumMap(map, [...keys]),
        studiesOrdered: sumMap(map, [...keys]),
        inProgress: map.ACCEPTED + map.IN_PROGRESS,
        completed: map.COMPLETED,
      },
      breakdown: keys.map((substate) => ({ substate, count: map[substate] })),
    };
  }

  private async referralMetrics(orgId: string, range: ResolvedReportRange) {
    const where = { organizationId: orgId, createdAt: { gte: range.from, lt: range.to } };
    const [bySub, byDest] = await Promise.all([
      this.prisma.referralOrder.groupBy({ by: ["substate"], where, _count: { _all: true } }),
      this.prisma.referralOrder.groupBy({ by: ["destinationKind"], where, _count: { _all: true } }),
    ]);
    const subKeys = ["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"] as const;
    const destKeys = ["INTERNAL_DOCTOR", "INTERNAL_DEPARTMENT", "EXTERNAL"] as const;
    const sub = toCountMap(
      bySub.map((g) => ({ key: g.substate, _count: g._count })),
      [...subKeys],
    );
    const dest = toCountMap(
      byDest.map((g) => ({ key: g.destinationKind, _count: g._count })),
      [...destKeys],
    );
    const received = dest.INTERNAL_DOCTOR + dest.INTERNAL_DEPARTMENT;
    const sent = dest.EXTERNAL;
    return {
      summary: {
        total: sumMap(sub, [...subKeys]),
        sent,
        received,
        pending: sub.PENDING,
        accepted: sub.ACCEPTED,
        completed: sub.COMPLETED,
        rejected: sub.REJECTED,
      },
      breakdown: subKeys.map((substate) => ({ substate, count: sub[substate] })),
      byDestination: destKeys.map((kind) => ({ kind, count: dest[kind] })),
    };
  }

  /** Test helper exposure for timezone assertions */
  ymdNow(timezone: string, now = new Date()) {
    return ymdInTimeZone(now, timezone);
  }
}
