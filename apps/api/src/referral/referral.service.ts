import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { OrderStatus, Prisma, ReferralSubstate } from "@prisma/client";
import { REFERRAL_SUBSTATE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { ClinicalOrdersService } from "../clinical-orders/clinical-orders.service";
import { AuthUser } from "../common/auth/auth-user";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { presentPatient } from "../patients/patient.presenter";
import { ListReferralQueueQueryDto, ReferralActionDto, ReferralRejectDto } from "./referral.dto";

const CORE_TERMINAL: OrderStatus[] = ["CANCELLED", "REJECTED", "COMPLETED"];
const REFERRAL_TERMINAL: ReferralSubstate[] = ["COMPLETED", "CANCELLED", "REJECTED"];

const PATIENT_QUEUE_SELECT = {
  id: true,
  mrn: true,
  fullNameAr: true,
  fullNameEn: true,
  gender: true,
  dateOfBirth: true,
  phone: true,
  status: true,
  organizationId: true,
} as const;

@Injectable()
export class ReferralService {
  private readonly logger = new Logger(ReferralService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: ClinicalOrdersService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async queue(user: AuthUser, query: ListReferralQueueQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.buildQueueWhere(user, orgId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.referralOrder.findMany({
        where,
        include: this.queueInclude(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.referralOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(row, false, user)), total, page, pageSize };
  }

  async get(user: AuthUser, clinicalOrderId: string) {
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    this.assertReadable(user, row);
    return this.present(row, true, user);
  }

  async accept(user: AuthUser, clinicalOrderId: string, dto: ReferralActionDto = {}) {
    this.assertProcessor(user);
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "ACCEPTED");
    if (row.substate !== "PENDING") {
      throw new BadRequestException("Referral must be PENDING to accept");
    }
    await this.orders.transition(user, clinicalOrderId, "ACCEPTED", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.referralOrder.update({ where: { id: row.id }, data: { substate: "ACCEPTED" } });
        await this.appendTimeline(tx, user, row, "referral.accepted", {
          ar: "قبول الإحالة",
          en: "Referral accepted",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "referral.accepted",
            entity: "ReferralOrder",
            entityId: row.id,
            newJson: {
              referralOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousSubstate: "PENDING",
              newSubstate: "ACCEPTED",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "ReferralStatusUpdated",
          {
            orderId: clinicalOrderId,
            orderNumber: row.clinicalOrder.orderNumber,
            orderingDoctorId: row.clinicalOrder.orderingDoctorId,
            targetDoctorId: row.targetDoctorId,
            status: "ACCEPTED",
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, referralOrderId: row.id, err: String(err) }, "Referral accept failed");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async start(user: AuthUser, clinicalOrderId: string, dto: ReferralActionDto = {}) {
    this.assertProcessor(user);
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "IN_PROGRESS");
    if (row.substate !== "ACCEPTED") {
      throw new BadRequestException("Referral must be ACCEPTED to start");
    }
    if (row.clinicalOrder.status !== "ACCEPTED") {
      throw new BadRequestException("Clinical order must be ACCEPTED to start referral work");
    }
    await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.referralOrder.update({ where: { id: row.id }, data: { substate: "IN_PROGRESS" } });
        await this.appendTimeline(tx, user, row, "referral.started", {
          ar: "بدء معالجة الإحالة",
          en: "Referral processing started",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "referral.started",
            entity: "ReferralOrder",
            entityId: row.id,
            newJson: {
              referralOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousSubstate: "ACCEPTED",
              newSubstate: "IN_PROGRESS",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "ReferralStatusUpdated",
          {
            orderId: clinicalOrderId,
            orderNumber: row.clinicalOrder.orderNumber,
            orderingDoctorId: row.clinicalOrder.orderingDoctorId,
            targetDoctorId: row.targetDoctorId,
            status: "IN_PROGRESS",
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, referralOrderId: row.id, err: String(err) }, "Referral start failed");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async complete(user: AuthUser, clinicalOrderId: string, dto: ReferralActionDto = {}) {
    this.assertProcessor(user);
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "COMPLETED");
    if (row.substate !== "IN_PROGRESS") {
      throw new BadRequestException("Referral must be IN_PROGRESS to complete");
    }
    if (dto.expectedVersion != null && row.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    await this.orders.transition(user, clinicalOrderId, "COMPLETED", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.referralOrder.update({ where: { id: row.id }, data: { substate: "COMPLETED" } });
        await this.appendTimeline(tx, user, row, "referral.completed", {
          ar: "اكتمال الإحالة",
          en: "Referral completed",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "referral.completed",
            entity: "ReferralOrder",
            entityId: row.id,
            newJson: {
              referralOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousSubstate: "IN_PROGRESS",
              newSubstate: "COMPLETED",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "ReferralStatusUpdated",
          {
            orderId: clinicalOrderId,
            orderNumber: row.clinicalOrder.orderNumber,
            orderingDoctorId: row.clinicalOrder.orderingDoctorId,
            targetDoctorId: row.targetDoctorId,
            status: "COMPLETED",
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, referralOrderId: row.id, err: String(err) }, "Referral complete failed");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async reject(user: AuthUser, clinicalOrderId: string, dto: ReferralRejectDto = {}) {
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    this.assertRejectable(user, row);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "REJECTED");
    if (!["PENDING", "ACCEPTED"].includes(row.substate)) {
      throw new BadRequestException("Referral cannot be rejected from this state");
    }
    await this.orders.transition(user, clinicalOrderId, "REJECTED", dto.reason, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.referralOrder.update({ where: { id: row.id }, data: { substate: "REJECTED" } });
        await this.appendTimeline(tx, user, row, "referral.rejected", {
          ar: "رفض الإحالة",
          en: "Referral rejected",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "referral.rejected",
            entity: "ReferralOrder",
            entityId: row.id,
            newJson: {
              referralOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousSubstate: row.substate,
              newSubstate: "REJECTED",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "ReferralStatusUpdated",
          {
            orderId: clinicalOrderId,
            orderNumber: row.clinicalOrder.orderNumber,
            orderingDoctorId: row.clinicalOrder.orderingDoctorId,
            targetDoctorId: row.targetDoctorId,
            status: "REJECTED",
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, referralOrderId: row.id, err: String(err) }, "Referral reject failed");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async cancel(user: AuthUser, clinicalOrderId: string, dto: ReferralRejectDto = {}) {
    const orgId = this.orgId(user);
    const row = await this.requireReferral(clinicalOrderId, orgId);
    const isOrderingDoctor = row.clinicalOrder.orderingDoctorId === user.id;
    const isBreakGlass = user.roles.includes("SUPER_ADMIN") || user.roles.includes("CENTER_ADMIN");
    if (!isOrderingDoctor && !isBreakGlass) {
      throw new ForbiddenException("Only the ordering doctor can cancel this referral");
    }
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "CANCELLED");
    await this.orders.cancel(user, clinicalOrderId, dto.reason, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.referralOrder.update({ where: { id: row.id }, data: { substate: "CANCELLED" } });
        await this.appendTimeline(tx, user, row, "referral.cancelled", {
          ar: "إلغاء الإحالة",
          en: "Referral cancelled",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "referral.cancelled",
            entity: "ReferralOrder",
            entityId: row.id,
            newJson: {
              referralOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousSubstate: row.substate,
              newSubstate: "CANCELLED",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "ReferralStatusUpdated",
          {
            orderId: clinicalOrderId,
            orderNumber: row.clinicalOrder.orderNumber,
            orderingDoctorId: row.clinicalOrder.orderingDoctorId,
            targetDoctorId: row.targetDoctorId,
            status: "CANCELLED",
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, referralOrderId: row.id, err: String(err) }, "Referral cancel failed");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  private buildQueueWhere(
    user: AuthUser,
    orgId: string,
    query: ListReferralQueueQueryDto,
  ): Prisma.ReferralOrderWhereInput {
    const canProcess = this.canProcess(user);
    const view = query.view ?? (canProcess ? "all" : "sent");
    const clinical: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderType: "REFERRAL",
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.referringDoctorId ? { orderingDoctorId: query.referringDoctorId } : {}),
    };
    const where: Prisma.ReferralOrderWhereInput = {
      organizationId: orgId,
      ...(query.substate ? { substate: query.substate } : {}),
      ...(query.targetDoctorId ? { targetDoctorId: query.targetDoctorId } : {}),
      ...(query.targetDepartmentId ? { targetDepartmentId: query.targetDepartmentId } : {}),
      ...(query.destinationKind ? { destinationKind: query.destinationKind } : {}),
      clinicalOrder: clinical,
    };
    if (view === "sent") {
      where.clinicalOrder = { ...clinical, orderingDoctorId: user.id };
    } else if (view === "received") {
      where.targetDoctorId = user.id;
      where.destinationKind = "INTERNAL_DOCTOR";
    } else if (!canProcess) {
      throw new ForbiddenException("Full referral queue requires coordinator access");
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { clinicalOrder: { orderNumber: { contains: q, mode: "insensitive" } } },
        { clinicalOrder: { patient: { mrn: { contains: q, mode: "insensitive" } } } },
        { clinicalOrder: { patient: { fullNameAr: { contains: q, mode: "insensitive" } } } },
        { clinicalOrder: { patient: { fullNameEn: { contains: q, mode: "insensitive" } } } },
        { requestedService: { contains: q, mode: "insensitive" } },
      ];
    }
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {
        ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
      };
    }
    return where;
  }

  private queueInclude() {
    return {
      targetDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
      targetDepartment: { select: { id: true, nameAr: true, nameEn: true, type: true } },
      clinicalOrder: {
        include: {
          patient: { select: PATIENT_QUEUE_SELECT },
          orderingDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          department: { select: { id: true, nameAr: true, nameEn: true, type: true } },
          items: { select: { id: true, nameAr: true, nameEn: true, catalogCode: true, instructions: true } },
        },
      },
    };
  }

  private async requireReferral(clinicalOrderId: string, orgId: string) {
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id: clinicalOrderId, organizationId: orgId },
      select: { id: true, orderType: true, organizationId: true },
    });
    if (!order) throw new NotFoundException();
    if (order.orderType !== "REFERRAL") throw new BadRequestException("Not a referral order");
    const row = await this.prisma.referralOrder.findFirst({
      where: {
        clinicalOrderId,
        organizationId: orgId,
        clinicalOrder: { organizationId: orgId, orderType: "REFERRAL" },
      },
      include: this.queueInclude(),
    });
    if (!row) throw new NotFoundException();
    if (row.organizationId !== orgId || row.clinicalOrder.organizationId !== orgId) {
      throw new NotFoundException();
    }
    return row;
  }

  private present(row: any, includeDetail: boolean, user: AuthUser) {
    const co = row.clinicalOrder;
    const status: OrderStatus = co.status;
    const actionable =
      !CORE_TERMINAL.includes(status) && !REFERRAL_TERMINAL.includes(row.substate as ReferralSubstate);
    const patient = co.patient
      ? presentPatient({
          id: co.patient.id,
          mrn: co.patient.mrn,
          fullNameAr: co.patient.fullNameAr,
          fullNameEn: co.patient.fullNameEn,
          gender: co.patient.gender,
          dateOfBirth: co.patient.dateOfBirth,
          phone: co.patient.phone,
        })
      : null;
    const showClinical = this.canReadClinicalDetail(user, row);
    return {
      id: row.id,
      clinicalOrderId: co.id,
      organizationId: row.organizationId,
      orderNumber: co.orderNumber,
      orderType: co.orderType,
      substate: row.substate,
      status,
      priority: co.priority,
      version: co.version,
      createdAt: row.createdAt,
      encounterId: co.encounterId,
      actionable,
      destinationKind: row.destinationKind,
      targetDoctor: row.targetDoctor,
      targetDepartment: row.targetDepartment,
      externalName: includeDetail && showClinical ? row.externalName : undefined,
      externalSpecialty: includeDetail && showClinical ? row.externalSpecialty : undefined,
      externalFacility: includeDetail && showClinical ? row.externalFacility : undefined,
      reason: showClinical ? row.reason : undefined,
      clinicalSummary: includeDetail && showClinical ? row.clinicalSummary : undefined,
      requestedService: row.requestedService,
      patient,
      orderingDoctor: co.orderingDoctor,
      department: co.department,
      items: includeDetail && showClinical ? co.items : undefined,
    };
  }

  private assertReadable(user: AuthUser, row: any) {
    if (this.canProcess(user) || this.canReadClinicalDetail(user, row)) return;
    throw new ForbiddenException("Not authorized to view this referral");
  }

  private canReadClinicalDetail(user: AuthUser, row: any) {
    if (this.canProcess(user) || user.roles.includes("SUPER_ADMIN")) return true;
    if (row.clinicalOrder.orderingDoctorId === user.id) return true;
    if (row.destinationKind === "INTERNAL_DOCTOR" && row.targetDoctorId === user.id) return true;
    return false;
  }

  private canProcess(user: AuthUser) {
    return user.roles.includes("REFERRAL_COORDINATOR") || user.roles.includes("SUPER_ADMIN");
  }

  private assertProcessor(user: AuthUser) {
    if (!this.canProcess(user)) {
      throw new ForbiddenException("Referral coordinator must process this referral");
    }
  }

  private assertRejectable(user: AuthUser, row: any) {
    const isOrderingDoctor = row.clinicalOrder.orderingDoctorId === user.id && row.substate === "PENDING";
    if (this.canProcess(user) || isOrderingDoctor) return;
    throw new ForbiddenException("Not authorized to reject this referral");
  }

  private assertProcessable(status: OrderStatus) {
    if (CORE_TERMINAL.includes(status)) {
      throw new BadRequestException(`Referral work is not allowed on a ${status} order`);
    }
  }

  private assertSubstate(from: ReferralSubstate, to: ReferralSubstate) {
    if (!canTransition(REFERRAL_SUBSTATE_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition referral substate ${from} → ${to}`);
    }
  }

  private appendTimeline(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    row: { id: string; clinicalOrder: { id: string; patientId: string; encounterId: string } },
    eventType: string,
    titles: { ar: string; en: string },
  ) {
    return this.timeline.append(
      {
        organizationId: user.organizationId!,
        patientId: row.clinicalOrder.patientId,
        encounterId: row.clinicalOrder.encounterId,
        eventType,
        titleAr: titles.ar,
        titleEn: titles.en,
        actorId: user.id,
        payload: { orderId: row.clinicalOrder.id, referralOrderId: row.id },
      },
      tx,
    );
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
