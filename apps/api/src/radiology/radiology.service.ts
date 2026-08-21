import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { OrderStatus, Prisma, RadiologySubstate } from "@prisma/client";
import { RADIOLOGY_SUBSTATE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { ClinicalOrdersService } from "../clinical-orders/clinical-orders.service";
import { AuthUser } from "../common/auth/auth-user";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { presentPatient } from "../patients/patient.presenter";
import { CompleteRadiologyDto, ListRadiologyQueueQueryDto, RadiologyActionDto } from "./radiology.dto";

const CORE_TERMINAL: OrderStatus[] = ["CANCELLED", "REJECTED", "COMPLETED"];
const RADIOLOGY_TERMINAL: RadiologySubstate[] = ["COMPLETED", "CANCELLED", "REJECTED"];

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
  allergies: { select: { substance: true, severity: true, status: true } },
} as const;

@Injectable()
export class RadiologyService {
  private readonly logger = new Logger(RadiologyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: ClinicalOrdersService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  catalog(orgId: string) {
    return this.prisma.radiologyStudy.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { nameEn: "asc" },
    });
  }

  async queue(user: AuthUser, query: ListRadiologyQueueQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.buildQueueWhere(orgId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.radiologyOrder.findMany({
        where,
        include: this.queueInclude(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.radiologyOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(row, false)), total, page, pageSize };
  }

  async get(user: AuthUser, clinicalOrderId: string) {
    const orgId = this.orgId(user);
    const row = await this.requireRadiology(clinicalOrderId, orgId);
    return this.present(row, true);
  }

  async accept(user: AuthUser, clinicalOrderId: string, dto: RadiologyActionDto = {}) {
    const orgId = this.orgId(user);
    const row = await this.requireRadiology(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "ACCEPTED");
    if (row.substate !== "PENDING") {
      throw new BadRequestException("Radiology order must be PENDING to accept");
    }
    await this.orders.transition(user, clinicalOrderId, "ACCEPTED", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.radiologyOrder.update({ where: { id: row.id }, data: { substate: "ACCEPTED" } });
        await this.appendTimeline(tx, user, row, "radiology.accepted", {
          ar: "قبول طلب الأشعة",
          en: "Radiology order accepted",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "radiology.accepted",
            entity: "RadiologyOrder",
            entityId: row.id,
            newJson: {
              radiologyOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousStatus: "PENDING",
              newStatus: "ACCEPTED",
              actorId: user.id,
            },
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error(
        { clinicalOrderId, radiologyOrderId: row.id, err: String(err) },
        "Radiology accept update failed after Core transition",
      );
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async start(user: AuthUser, clinicalOrderId: string, dto: RadiologyActionDto = {}) {
    const orgId = this.orgId(user);
    const row = await this.requireRadiology(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    this.assertSubstate(row.substate, "IN_PROGRESS");
    if (row.substate !== "ACCEPTED") {
      throw new BadRequestException("Radiology order must be ACCEPTED to start");
    }
    if (row.clinicalOrder.status !== "ACCEPTED") {
      throw new BadRequestException("Clinical order must be ACCEPTED to start radiology work");
    }
    await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.radiologyOrder.update({ where: { id: row.id }, data: { substate: "IN_PROGRESS" } });
        await this.appendTimeline(tx, user, row, "radiology.started", {
          ar: "بدء إجراء الأشعة",
          en: "Radiology study started",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "radiology.started",
            entity: "RadiologyOrder",
            entityId: row.id,
            newJson: {
              radiologyOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              previousStatus: "ACCEPTED",
              newStatus: "IN_PROGRESS",
              actorId: user.id,
            },
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error(
        { clinicalOrderId, radiologyOrderId: row.id, err: String(err) },
        "Radiology start update failed after Core transition",
      );
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async complete(user: AuthUser, clinicalOrderId: string, dto: CompleteRadiologyDto) {
    const orgId = this.orgId(user);
    const row = await this.requireRadiology(clinicalOrderId, orgId);
    this.assertProcessable(row.clinicalOrder.status);
    if (row.substate !== "IN_PROGRESS") {
      throw new BadRequestException("Radiology order must be IN_PROGRESS to complete a study");
    }
    if (dto.expectedVersion != null && row.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    const item = row.clinicalOrder.items.find((i) => i.id === dto.orderItemId);
    if (!item) throw new BadRequestException("Study item does not belong to this radiology order");
    const existing = row.studyRecords.find((r) => r.orderItemId === dto.orderItemId);
    if (existing) throw new BadRequestException("This study item was already completed");

    const studyDone = item.nameEn;
    let recordId = "";
    let fully = false;

    await this.prisma.$transaction(async (tx) => {
      const created = await tx.radiologyStudyRecord.create({
        data: {
          radiologyOrderId: row.id,
          orderItemId: item.id,
          studyId: item.radiologyStudyId,
          technicianId: user.id,
          studyDone,
          notes: dto.notes,
        },
      });
      recordId = created.id;
      const completedItemIds = new Set([
        ...row.studyRecords.map((r) => r.orderItemId).filter(Boolean),
        item.id,
      ]);
      fully = row.clinicalOrder.items.every((i) => completedItemIds.has(i.id));
      if (fully) {
        this.assertSubstate(row.substate, "COMPLETED");
        await tx.radiologyOrder.update({ where: { id: row.id }, data: { substate: "COMPLETED" } });
      }
    });

    if (fully) {
      try {
        if (row.clinicalOrder.status === "IN_PROGRESS") {
          await this.orders.transition(user, clinicalOrderId, "COMPLETED");
        } else {
          throw new BadRequestException(`Cannot complete clinical order from ${row.clinicalOrder.status}`);
        }
      } catch (err) {
        this.logger.error(
          { clinicalOrderId, radiologyOrderId: row.id, err: String(err) },
          "Radiology order completed but Core transition failed",
        );
        throw err;
      }
      await this.prisma.$transaction(async (tx) => {
        await this.appendTimeline(tx, user, row, "radiology.completed", {
          ar: "اكتمال طلب الأشعة",
          en: "Radiology study completed",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "radiology.completed",
            entity: "RadiologyOrder",
            entityId: row.id,
            newJson: {
              radiologyOrderId: row.id,
              clinicalOrderId,
              encounterId: row.clinicalOrder.encounterId,
              recordId,
              studyCount: row.clinicalOrder.items.length,
              previousStatus: "IN_PROGRESS",
              newStatus: "COMPLETED",
              actorId: user.id,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "RadiologyOrderCompleted",
          { orderId: clinicalOrderId, doctorId: row.clinicalOrder.orderingDoctorId },
          tx,
        );
      });
    } else {
      await this.audit.log({
        organizationId: orgId,
        userId: user.id,
        action: "radiology.study_completed",
        entity: "RadiologyStudyRecord",
        entityId: recordId,
        newJson: {
          radiologyOrderId: row.id,
          clinicalOrderId,
          encounterId: row.clinicalOrder.encounterId,
          recordId,
          orderItemId: item.id,
        },
      });
    }

    return this.get(user, clinicalOrderId);
  }

  private buildQueueWhere(orgId: string, query: ListRadiologyQueueQueryDto): Prisma.RadiologyOrderWhereInput {
    const clinical: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderType: "RADIOLOGY",
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.doctorId ? { orderingDoctorId: query.doctorId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    };
    const where: Prisma.RadiologyOrderWhereInput = {
      organizationId: orgId,
      clinicalOrder: clinical,
      ...(query.substate ? { substate: query.substate } : {}),
    };
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { clinicalOrder: { orderNumber: { contains: q, mode: "insensitive" } } },
        { clinicalOrder: { patient: { mrn: { contains: q, mode: "insensitive" } } } },
        { clinicalOrder: { patient: { fullNameAr: { contains: q, mode: "insensitive" } } } },
        { clinicalOrder: { patient: { fullNameEn: { contains: q, mode: "insensitive" } } } },
        {
          clinicalOrder: {
            items: {
              some: {
                OR: [
                  { nameAr: { contains: q, mode: "insensitive" } },
                  { nameEn: { contains: q, mode: "insensitive" } },
                  { catalogCode: { contains: q, mode: "insensitive" } },
                ],
              },
            },
          },
        },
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
      studyRecords: {
        include: {
          technician: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          orderItem: { select: { id: true, nameAr: true, nameEn: true, catalogCode: true } },
          study: { select: { id: true, code: true, nameAr: true, nameEn: true } },
        },
        orderBy: { createdAt: "asc" as const },
      },
      clinicalOrder: {
        include: {
          patient: { select: PATIENT_QUEUE_SELECT },
          orderingDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          department: { select: { id: true, nameAr: true, nameEn: true, type: true } },
          items: {
            include: { radiologyStudy: { select: { id: true, code: true, nameAr: true, nameEn: true } } },
          },
        },
      },
    };
  }

  private async requireRadiology(clinicalOrderId: string, orgId: string) {
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id: clinicalOrderId, organizationId: orgId },
      select: { id: true, orderType: true, organizationId: true },
    });
    if (!order) throw new NotFoundException();
    if (order.orderType !== "RADIOLOGY") throw new BadRequestException("Not a radiology order");
    const row = await this.prisma.radiologyOrder.findFirst({
      where: {
        clinicalOrderId,
        organizationId: orgId,
        clinicalOrder: { organizationId: orgId, orderType: "RADIOLOGY" },
      },
      include: this.queueInclude(),
    });
    if (!row) throw new NotFoundException();
    if (row.organizationId !== orgId || row.clinicalOrder.organizationId !== orgId) {
      throw new NotFoundException();
    }
    return row;
  }

  private present(row: any, includeDetail: boolean) {
    const co = row.clinicalOrder;
    const status: OrderStatus = co.status;
    const actionable =
      !CORE_TERMINAL.includes(status) && !RADIOLOGY_TERMINAL.includes(row.substate as RadiologySubstate);
    const allergies = (co.patient?.allergies ?? [])
      .filter((a: { status?: string }) => a.status !== "INACTIVE")
      .map((a: { substance: string; severity: string }) => ({ substance: a.substance, severity: a.severity }));
    const patient = co.patient
      ? {
          ...presentPatient({
            id: co.patient.id,
            mrn: co.patient.mrn,
            fullNameAr: co.patient.fullNameAr,
            fullNameEn: co.patient.fullNameEn,
            gender: co.patient.gender,
            dateOfBirth: co.patient.dateOfBirth,
            phone: co.patient.phone,
          }),
          allergies,
        }
      : null;
    const completedItemIds = new Set(
      (row.studyRecords ?? []).map((r: { orderItemId?: string | null }) => r.orderItemId).filter(Boolean),
    );
    const items = (co.items ?? []).map((item: any) => ({
      id: item.id,
      nameAr: item.nameAr,
      nameEn: item.nameEn,
      catalogCode: item.catalogCode,
      radiologyStudyId: item.radiologyStudyId,
      code: item.radiologyStudy?.code ?? item.catalogCode,
      quantity: item.quantity,
      instructions: item.instructions,
      completed: completedItemIds.has(item.id),
    }));
    return {
      id: row.id,
      clinicalOrderId: co.id,
      organizationId: row.organizationId,
      orderNumber: co.orderNumber,
      orderType: co.orderType,
      substate: row.substate,
      status,
      priority: co.priority,
      notes: includeDetail ? co.notes : undefined,
      version: co.version,
      createdAt: row.createdAt,
      encounterId: co.encounterId,
      actionable,
      patient,
      orderingDoctor: co.orderingDoctor,
      department: co.department,
      items,
      studyRecords: includeDetail
        ? (row.studyRecords ?? []).map((r: any) => ({
            id: r.id,
            orderItemId: r.orderItemId,
            studyId: r.studyId,
            studyDone: r.studyDone,
            notes: r.notes,
            completedAt: r.completedAt,
            createdAt: r.createdAt,
            technician: r.technician,
            orderItem: r.orderItem,
            study: r.study,
          }))
        : (row.studyRecords ?? []).map((r: any) => ({
            id: r.id,
            orderItemId: r.orderItemId,
            studyDone: r.studyDone,
            createdAt: r.createdAt,
          })),
    };
  }

  private assertProcessable(status: OrderStatus) {
    if (CORE_TERMINAL.includes(status)) {
      throw new BadRequestException(`Radiology work is not allowed on a ${status} order`);
    }
  }

  private assertSubstate(from: RadiologySubstate, to: RadiologySubstate) {
    if (!canTransition(RADIOLOGY_SUBSTATE_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition radiology substate ${from} → ${to}`);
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
        payload: { orderId: row.clinicalOrder.id, radiologyOrderId: row.id },
      },
      tx,
    );
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
