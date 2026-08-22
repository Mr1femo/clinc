import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, PatientStatus, Prisma } from "@prisma/client";
import { APPOINTMENT_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";
import { CreateAppointmentDto, ListAppointmentsQueryDto, QueueQueryDto, RescheduleAppointmentDto } from "./scheduling.dto";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { dayRangeInTimeZone, ymdInTimeZone } from "../common/org-day";

/** Default length used for overlap when `endsAt` is omitted. */
export const DEFAULT_APPOINTMENT_MINUTES = 30;

const APPT_INCLUDE = {
  patient: true,
  doctor: { omit: { passwordHash: true as const } },
  department: true,
  encounter: { select: { id: true, status: true, doctorId: true, startedAt: true, closedAt: true } },
};

/**
 * Overlap policy:
 * Two appointments conflict when they share the same organization and the same
 * doctor OR the same patient, neither is CANCELLED/NO_SHOW, and their intervals
 * overlap. Interval is [startsAt, endsAt). Missing endsAt is treated as
 * startsAt + 30 minutes. Reschedule excludes the appointment being edited.
 */
@Injectable()
export class SchedulingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async list(user: AuthUser, query: ListAppointmentsQueryDto) {
    const orgId = this.orgId(user);
    const tz = await this.orgTimezone(orgId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const q = query.q?.trim();
    let doctorId = query.doctorId;
    if (user.roles.includes("DOCTOR") && !user.roles.includes("CENTER_ADMIN") && !user.roles.includes("SUPER_ADMIN")) {
      doctorId = user.id;
    }

    const where: Prisma.AppointmentWhereInput = {
      organizationId: orgId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(doctorId ? { doctorId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...this.dateWhere(query, tz),
      ...(q
        ? {
            OR: [
              { reason: { contains: q, mode: "insensitive" } },
              { patient: { fullNameAr: { contains: q, mode: "insensitive" } } },
              { patient: { fullNameEn: { contains: q, mode: "insensitive" } } },
              { patient: { mrn: { contains: q, mode: "insensitive" } } },
              { patient: { phone: { contains: q } } },
              { doctor: { fullNameAr: { contains: q, mode: "insensitive" } } },
              { doctor: { fullNameEn: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.appointment.findMany({
        where,
        include: APPT_INCLUDE,
        orderBy: { startsAt: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return { items: rows.map(presentAppointment), total, page, pageSize };
  }

  async queue(user: AuthUser, query: QueueQueryDto) {
    const orgId = this.orgId(user);
    const tz = await this.orgTimezone(orgId);
    const date = query.date || ymdInTimeZone(new Date(), tz);
    return this.list(user, {
      date,
      status: query.status,
      departmentId: query.departmentId,
      doctorId: user.roles.includes("DOCTOR") ? user.id : undefined,
      page: query.page,
      pageSize: query.pageSize ?? 50,
    });
  }

  async get(user: AuthUser, id: string) {
    const appt = await this.prisma.appointment.findFirst({
      where: { id, organizationId: this.orgId(user) },
      include: APPT_INCLUDE,
    });
    if (!appt) throw new NotFoundException();
    return presentAppointment(appt);
  }

  async create(user: AuthUser, dto: CreateAppointmentDto) {
    const orgId = this.orgId(user);
    const { patient, doctor, departmentId } = await this.assertBookable(orgId, dto);
    this.assertRange(dto.startsAt, dto.endsAt);
    await this.assertNoOverlap(orgId, {
      doctorId: dto.doctorId,
      patientId: dto.patientId,
      startsAt: new Date(dto.startsAt),
      endsAt: this.effectiveEnd(dto.startsAt, dto.endsAt),
    });

    const appt = await this.prisma.appointment.create({
      data: {
        organizationId: orgId,
        patientId: patient.id,
        doctorId: doctor.id,
        departmentId,
        startsAt: new Date(dto.startsAt),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        reason: dto.reason,
        status: AppointmentStatus.BOOKED,
      },
      include: APPT_INCLUDE,
    });
    await this.audit.log({
      organizationId: orgId,
      userId: user.id,
      action: "appointment.created",
      entity: "Appointment",
      entityId: appt.id,
      newJson: { status: appt.status, startsAt: appt.startsAt },
    });
    await this.timeline.append({
      organizationId: orgId,
      patientId: patient.id,
      eventType: "appointment.created",
      titleAr: "تم حجز موعد",
      titleEn: "Appointment booked",
      actorId: user.id,
      payload: { appointmentId: appt.id },
    });
    await this.outbox.enqueue(orgId, "AppointmentCreated", {
      appointmentId: appt.id,
      doctorId: appt.doctorId,
    });
    return presentAppointment(appt);
  }

  async reschedule(user: AuthUser, id: string, dto: RescheduleAppointmentDto) {
    const existing = await this.requireAppointment(user, id);
    if (existing.status !== AppointmentStatus.BOOKED) {
      throw new BadRequestException("Only BOOKED appointments can be rescheduled");
    }
    const doctorId = dto.doctorId ?? existing.doctorId;
    const patientId = existing.patientId;
    const startsAt = dto.startsAt ?? existing.startsAt.toISOString();
    const endsAt = dto.endsAt === undefined ? existing.endsAt?.toISOString() : dto.endsAt;
    const departmentId = dto.departmentId ?? existing.departmentId;
    await this.assertBookable(this.orgId(user), { patientId, doctorId, departmentId, startsAt, endsAt });
    this.assertRange(startsAt, endsAt);
    await this.assertNoOverlap(
      this.orgId(user),
      {
        doctorId,
        patientId,
        startsAt: new Date(startsAt),
        endsAt: this.effectiveEnd(startsAt, endsAt),
      },
      id,
    );
    const updated = await this.prisma.appointment.update({
      where: { id },
      data: {
        doctorId,
        departmentId,
        startsAt: new Date(startsAt),
        endsAt: endsAt ? new Date(endsAt) : null,
        reason: dto.reason === undefined ? undefined : dto.reason,
      },
      include: APPT_INCLUDE,
    });
    await this.audit.log({
      organizationId: this.orgId(user),
      userId: user.id,
      action: "appointment.rescheduled",
      entity: "Appointment",
      entityId: id,
      previousJson: { startsAt: existing.startsAt, doctorId: existing.doctorId },
      newJson: { startsAt: updated.startsAt, doctorId: updated.doctorId },
    });
    return presentAppointment(updated);
  }

  async arrive(user: AuthUser, id: string) {
    const appt = await this.requireAppointment(user, id);
    await this.assertPatientActive(this.orgId(user), appt.patientId);
    this.assertTransition(appt.status, AppointmentStatus.ARRIVED);
    const updated = await this.prisma.appointment.update({
      where: { id: appt.id },
      data: { status: AppointmentStatus.ARRIVED, arrivedAt: new Date() },
      include: APPT_INCLUDE,
    });
    await this.audit.log({
      organizationId: this.orgId(user),
      userId: user.id,
      action: "appointment.arrived",
      entity: "Appointment",
      entityId: id,
      previousJson: { status: appt.status },
      newJson: { status: AppointmentStatus.ARRIVED },
    });
    await this.timeline.append({
      organizationId: this.orgId(user),
      patientId: appt.patientId,
      eventType: "appointment.arrived",
      titleAr: "وصول المريض للعيادة",
      titleEn: "Patient arrived",
      actorId: user.id,
      payload: { appointmentId: appt.id },
    });
    await this.outbox.enqueue(this.orgId(user), "AppointmentArrived", {
      appointmentId: appt.id,
      doctorId: appt.doctorId,
    });
    return presentAppointment(updated);
  }

  async cancel(user: AuthUser, id: string) {
    const appt = await this.requireAppointment(user, id);
    this.assertTransition(appt.status, AppointmentStatus.CANCELLED);
    const updated = await this.prisma.appointment.update({
      where: { id: appt.id },
      data: { status: AppointmentStatus.CANCELLED },
      include: APPT_INCLUDE,
    });
    await this.audit.log({
      organizationId: this.orgId(user),
      userId: user.id,
      action: "appointment.cancelled",
      entity: "Appointment",
      entityId: id,
      previousJson: { status: appt.status },
      newJson: { status: AppointmentStatus.CANCELLED },
    });
    await this.timeline.append({
      organizationId: this.orgId(user),
      patientId: appt.patientId,
      eventType: "appointment.cancelled",
      titleAr: "تم إلغاء الموعد",
      titleEn: "Appointment cancelled",
      actorId: user.id,
      payload: { appointmentId: appt.id },
    });
    await this.outbox.enqueue(this.orgId(user), "AppointmentCancelled", {
      appointmentId: appt.id,
      doctorId: appt.doctorId,
    });
    return presentAppointment(updated);
  }

  async noShow(user: AuthUser, id: string) {
    const appt = await this.requireAppointment(user, id);
    this.assertTransition(appt.status, AppointmentStatus.NO_SHOW);
    const updated = await this.prisma.appointment.update({
      where: { id: appt.id },
      data: { status: AppointmentStatus.NO_SHOW },
      include: APPT_INCLUDE,
    });
    await this.audit.log({
      organizationId: this.orgId(user),
      userId: user.id,
      action: "appointment.no_show",
      entity: "Appointment",
      entityId: id,
      previousJson: { status: appt.status },
      newJson: { status: AppointmentStatus.NO_SHOW },
    });
    await this.timeline.append({
      organizationId: this.orgId(user),
      patientId: appt.patientId,
      eventType: "appointment.no_show",
      titleAr: "المريض لم يحضر",
      titleEn: "Patient no-show",
      actorId: user.id,
      payload: { appointmentId: appt.id },
    });
    await this.outbox.enqueue(this.orgId(user), "AppointmentNoShow", {
      appointmentId: appt.id,
      doctorId: appt.doctorId,
    });
    return presentAppointment(updated);
  }

  assertTransition(from: AppointmentStatus | string, to: AppointmentStatus | string) {
    if (!canTransition(APPOINTMENT_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition ${from} → ${to}`);
    }
  }

  private dateWhere(query: ListAppointmentsQueryDto, tz: string): Prisma.AppointmentWhereInput {
    if (query.dateFrom || query.dateTo) {
      return {
        startsAt: {
          ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
          ...(query.dateTo ? { lt: new Date(query.dateTo) } : {}),
        },
      };
    }
    if (query.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(query.date)) throw new BadRequestException("Invalid date");
      const { start, end } = dayRangeInTimeZone(query.date, tz);
      return { startsAt: { gte: start, lt: end } };
    }
    if (query.q) return {};
    const today = ymdInTimeZone(new Date(), tz);
    const { start, end } = dayRangeInTimeZone(today, tz);
    return { startsAt: { gte: start, lt: end } };
  }

  private async assertBookable(
    orgId: string,
    dto: { patientId: string; doctorId: string; departmentId?: string; startsAt?: string; endsAt?: string },
  ) {
    const patient = await this.assertPatientActive(orgId, dto.patientId);
    const doctor = await this.prisma.user.findFirst({
      where: {
        id: dto.doctorId,
        organizationId: orgId,
        isActive: true,
        userRoles: { some: { role: { key: "DOCTOR" } } },
      },
      include: { userDepartments: true },
    });
    if (!doctor) throw new BadRequestException("Doctor not found in this organization");
    let departmentId = dto.departmentId || doctor.homeClinicId || undefined;
    if (!departmentId) throw new BadRequestException("Doctor has no clinic assigned");
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId: orgId, isActive: true },
    });
    if (!department) throw new BadRequestException("Department not found in this organization");
    const assigned =
      doctor.homeClinicId === departmentId || doctor.userDepartments.some((d) => d.departmentId === departmentId);
    if (!assigned) throw new BadRequestException("Doctor is not assigned to this clinic");
    return { patient, doctor, departmentId };
  }

  async assertPatientActive(orgId: string, patientId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: orgId } });
    if (!patient) throw new NotFoundException();
    if (patient.status === PatientStatus.ARCHIVED) {
      throw new BadRequestException("Archived patient must be restored before scheduling");
    }
    return patient;
  }

  private async assertNoOverlap(
    orgId: string,
    slot: { doctorId: string; patientId: string; startsAt: Date; endsAt: Date },
    excludeId?: string,
  ) {
    const candidates = await this.prisma.appointment.findMany({
      where: {
        organizationId: orgId,
        status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: [{ doctorId: slot.doctorId }, { patientId: slot.patientId }],
      },
    });
    const conflict = candidates.find((row) => {
      const otherEnd = row.endsAt ?? new Date(row.startsAt.getTime() + DEFAULT_APPOINTMENT_MINUTES * 60_000);
      return slot.startsAt < otherEnd && slot.endsAt > row.startsAt;
    });
    if (conflict) {
      throw new BadRequestException("Appointment overlaps an existing booking for this doctor or patient");
    }
  }

  private assertRange(startsAt: string, endsAt?: string | null) {
    const start = new Date(startsAt);
    if (Number.isNaN(start.getTime())) throw new BadRequestException("Invalid start time");
    if (endsAt) {
      const end = new Date(endsAt);
      if (Number.isNaN(end.getTime()) || !(end > start)) throw new BadRequestException("endsAt must be after startsAt");
    }
  }

  private effectiveEnd(startsAt: string, endsAt?: string | null) {
    if (endsAt) return new Date(endsAt);
    return new Date(new Date(startsAt).getTime() + DEFAULT_APPOINTMENT_MINUTES * 60_000);
  }

  private async requireAppointment(user: AuthUser, id: string) {
    const appt = await this.prisma.appointment.findFirst({
      where: { id, organizationId: this.orgId(user) },
    });
    if (!appt) throw new NotFoundException();
    return appt;
  }

  private async orgTimezone(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
    return org?.timezone || "Asia/Riyadh";
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}

export function presentAppointment<T extends { id: string }>(row: T) {
  return row;
}
