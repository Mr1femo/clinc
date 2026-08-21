import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { EncounterStatus, NursingSubstate, OrderStatus, PatientStatus, Prisma } from "@prisma/client";
import { NURSING_SUBSTATE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { ClinicalOrdersService } from "../clinical-orders/clinical-orders.service";
import { AuthUser } from "../common/auth/auth-user";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { presentPatient } from "../patients/patient.presenter";
import { assertVitals, presentVital, recordedFields } from "../encounters/vitals.util";
import {
  CompleteNursingDto,
  ListNursingQueueQueryDto,
  NursingActionDto,
  VitalsDto,
} from "./nursing.dto";

const CORE_TERMINAL: OrderStatus[] = ["CANCELLED", "REJECTED", "COMPLETED"];
const NURSING_TERMINAL: NursingSubstate[] = ["COMPLETED", "CANCELLED", "REJECTED"];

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
  currentMeds: { where: { isActive: true }, select: { name: true, dosage: true, frequency: true } },
} as const;

@Injectable()
export class NursingService {
  private readonly logger = new Logger(NursingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: ClinicalOrdersService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  catalog(orgId: string) {
    return this.prisma.nursingProcedure.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { nameEn: "asc" },
    });
  }

  async queue(user: AuthUser, query: ListNursingQueueQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.buildQueueWhere(orgId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.nursingOrder.findMany({
        where,
        include: this.queueInclude(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.nursingOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(row, false)), total, page, pageSize };
  }

  async get(user: AuthUser, clinicalOrderId: string) {
    const orgId = this.orgId(user);
    const n = await this.requireNursing(clinicalOrderId, orgId);
    const presented = this.present(n, true);
    const vitals = await this.prisma.vitalSign.findMany({
      where: { encounterId: n.clinicalOrder.encounterId },
      orderBy: { recordedAt: "desc" },
      take: 20,
    });
    return {
      ...presented,
      vitals: vitals.map((v) => presentVital(v)),
    };
  }

  async accept(user: AuthUser, clinicalOrderId: string, dto: NursingActionDto = {}) {
    const orgId = this.orgId(user);
    const n = await this.requireNursing(clinicalOrderId, orgId);
    this.assertProcessable(n.clinicalOrder.status);
    this.assertSubstate(n.substate, "ACCEPTED");
    if (n.substate !== "PENDING") {
      throw new BadRequestException("Nursing order must be PENDING to accept");
    }
    await this.orders.transition(user, clinicalOrderId, "ACCEPTED", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.nursingOrder.update({ where: { id: n.id }, data: { substate: "ACCEPTED" } });
        await this.appendTimeline(tx, user, n, "nursing.accepted", {
          ar: "قبول طلب التمريض",
          en: "Nursing order accepted",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "nursing.accepted",
            entity: "NursingOrder",
            entityId: n.id,
            newJson: { nursingOrderId: n.id, clinicalOrderId, encounterId: n.clinicalOrder.encounterId },
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, nursingOrderId: n.id, err: String(err) }, "Nursing accept update failed after Core transition");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async start(user: AuthUser, clinicalOrderId: string, dto: NursingActionDto = {}) {
    const orgId = this.orgId(user);
    const n = await this.requireNursing(clinicalOrderId, orgId);
    this.assertProcessable(n.clinicalOrder.status);
    this.assertSubstate(n.substate, "IN_PROGRESS");
    if (n.substate !== "ACCEPTED") {
      throw new BadRequestException("Nursing order must be ACCEPTED to start");
    }
    if (n.clinicalOrder.status !== "ACCEPTED") {
      throw new BadRequestException("Clinical order must be ACCEPTED to start nursing work");
    }
    await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS", undefined, dto.expectedVersion);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.nursingOrder.update({ where: { id: n.id }, data: { substate: "IN_PROGRESS" } });
        await this.appendTimeline(tx, user, n, "nursing.started", {
          ar: "بدء إجراء التمريض",
          en: "Nursing procedure started",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "nursing.started",
            entity: "NursingOrder",
            entityId: n.id,
            newJson: { nursingOrderId: n.id, clinicalOrderId, encounterId: n.clinicalOrder.encounterId },
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error({ clinicalOrderId, nursingOrderId: n.id, err: String(err) }, "Nursing start update failed after Core transition");
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async complete(user: AuthUser, clinicalOrderId: string, dto: CompleteNursingDto) {
    const orgId = this.orgId(user);
    const n = await this.requireNursing(clinicalOrderId, orgId);
    this.assertProcessable(n.clinicalOrder.status);
    if (n.substate !== "IN_PROGRESS") {
      throw new BadRequestException("Nursing order must be IN_PROGRESS to complete a procedure");
    }
    if (dto.expectedVersion != null && n.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    const item = n.clinicalOrder.items.find((i) => i.id === dto.orderItemId);
    if (!item) throw new BadRequestException("Procedure item does not belong to this nursing order");
    const existing = n.records.find((r) => r.orderItemId === dto.orderItemId);
    if (existing) throw new BadRequestException("This procedure item was already completed");

    const procedureDone = item.nameEn;
    let recordId = "";
    let fully = false;

    await this.prisma.$transaction(async (tx) => {
      const created = await tx.nursingProcedureRecord.create({
        data: {
          nursingOrderId: n.id,
          orderItemId: item.id,
          procedureId: item.procedureId,
          nurseId: user.id,
          procedureDone,
          medicationGiven: dto.medicationGiven,
          notes: dto.notes,
          startedAt: dto.startedAt ? new Date(dto.startedAt) : new Date(),
          endedAt: new Date(),
        },
      });
      recordId = created.id;
      const completedItemIds = new Set([
        ...n.records.map((r) => r.orderItemId).filter(Boolean),
        item.id,
      ]);
      fully = n.clinicalOrder.items.every((i) => completedItemIds.has(i.id));
      if (fully) {
        this.assertSubstate(n.substate, "COMPLETED");
        await tx.nursingOrder.update({ where: { id: n.id }, data: { substate: "COMPLETED" } });
      }
    });

    if (fully) {
      try {
        if (n.clinicalOrder.status === "IN_PROGRESS") {
          await this.orders.transition(user, clinicalOrderId, "COMPLETED");
        } else {
          throw new BadRequestException(`Cannot complete clinical order from ${n.clinicalOrder.status}`);
        }
      } catch (err) {
        this.logger.error({ clinicalOrderId, nursingOrderId: n.id, err: String(err) }, "Nursing order completed but Core transition failed");
        throw err;
      }
      await this.prisma.$transaction(async (tx) => {
        await this.appendTimeline(tx, user, n, "nursing.completed", {
          ar: "اكتمال إجراء التمريض",
          en: "Nursing procedure completed",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "nursing.completed",
            entity: "NursingOrder",
            entityId: n.id,
            newJson: {
              nursingOrderId: n.id,
              clinicalOrderId,
              encounterId: n.clinicalOrder.encounterId,
              recordId,
            },
          },
          tx,
        );
        await this.outbox.enqueue(
          orgId,
          "NursingProcedureCompleted",
          { orderId: clinicalOrderId, doctorId: n.clinicalOrder.orderingDoctorId },
          tx,
        );
      });
    } else {
      await this.audit.log({
        organizationId: orgId,
        userId: user.id,
        action: "nursing.procedure_completed",
        entity: "NursingProcedureRecord",
        entityId: recordId!,
        newJson: {
          nursingOrderId: n.id,
          clinicalOrderId,
          encounterId: n.clinicalOrder.encounterId,
          recordId,
          orderItemId: item.id,
        },
      });
    }

    return this.get(user, clinicalOrderId);
  }

  async recordVitals(user: AuthUser, dto: VitalsDto) {
    const orgId = this.orgId(user);
    const encounter = await this.prisma.encounter.findFirst({
      where: { id: dto.encounterId, organizationId: orgId },
      include: { patient: { select: { id: true, organizationId: true, status: true } } },
    });
    if (!encounter) throw new NotFoundException("Encounter not found");
    if (encounter.patient.organizationId !== orgId) throw new NotFoundException();
    if (encounter.status === EncounterStatus.CLOSED || encounter.status === EncounterStatus.CANCELLED) {
      throw new BadRequestException("Cannot record vitals on a closed encounter");
    }
    if (encounter.patient.status === PatientStatus.ARCHIVED) {
      throw new BadRequestException("Archived patient must be restored before clinical changes");
    }
    assertVitals(dto);
    const fields = recordedFields(dto);
    const row = await this.prisma.vitalSign.create({
      data: {
        patientId: encounter.patientId,
        encounterId: encounter.id,
        recordedById: user.id,
        systolic: dto.systolic,
        diastolic: dto.diastolic,
        heartRate: dto.heartRate,
        respiratoryRate: dto.respiratoryRate,
        temperature: dto.temperature,
        spo2: dto.spo2,
        glucose: dto.glucose,
        weightKg: dto.weightKg,
        heightCm: dto.heightCm,
        notes: dto.notes,
      },
    });
    const payload: Prisma.InputJsonValue = { orderId: dto.clinicalOrderId ?? null };
    if (dto.clinicalOrderId) {
      const nursing = await this.prisma.nursingOrder.findFirst({
        where: { clinicalOrderId: dto.clinicalOrderId, organizationId: orgId },
        select: { id: true },
      });
      if (nursing) (payload as Record<string, string>).nursingOrderId = nursing.id;
    }
    await this.timeline.append({
      organizationId: orgId,
      patientId: encounter.patientId,
      encounterId: encounter.id,
      eventType: "vitals.recorded",
      titleAr: "تسجيل العلامات الحيوية",
      titleEn: "Vital signs recorded",
      actorId: user.id,
      payload,
    });
    await this.audit.log({
      organizationId: orgId,
      userId: user.id,
      action: "vitals.recorded",
      entity: "VitalSign",
      entityId: row.id,
      newJson: { encounterId: encounter.id, vitalSignId: row.id, fieldsRecorded: fields },
    });
    return presentVital(row);
  }

  private buildQueueWhere(orgId: string, query: ListNursingQueueQueryDto): Prisma.NursingOrderWhereInput {
    const clinical: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderType: "NURSING",
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.doctorId ? { orderingDoctorId: query.doctorId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    };
    const where: Prisma.NursingOrderWhereInput = {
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
      records: {
        include: {
          nurse: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          orderItem: { select: { id: true, nameAr: true, nameEn: true, catalogCode: true } },
          procedure: { select: { id: true, code: true, nameAr: true, nameEn: true } },
        },
        orderBy: { createdAt: "asc" as const },
      },
      clinicalOrder: {
        include: {
          patient: { select: PATIENT_QUEUE_SELECT },
          orderingDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          department: { select: { id: true, nameAr: true, nameEn: true, type: true } },
          items: { include: { procedure: { select: { id: true, code: true, nameAr: true, nameEn: true } } } },
        },
      },
    };
  }

  private async requireNursing(clinicalOrderId: string, orgId: string) {
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id: clinicalOrderId, organizationId: orgId },
      select: { id: true, orderType: true, organizationId: true },
    });
    if (!order) throw new NotFoundException();
    if (order.orderType !== "NURSING") throw new BadRequestException("Not a nursing order");
    const n = await this.prisma.nursingOrder.findFirst({
      where: {
        clinicalOrderId,
        organizationId: orgId,
        clinicalOrder: { organizationId: orgId, orderType: "NURSING" },
      },
      include: this.queueInclude(),
    });
    if (!n) throw new NotFoundException();
    if (n.organizationId !== orgId || n.clinicalOrder.organizationId !== orgId) {
      throw new NotFoundException();
    }
    return n;
  }

  private present(n: any, includeDetail: boolean) {
    const co = n.clinicalOrder;
    const status: OrderStatus = co.status;
    const actionable =
      !CORE_TERMINAL.includes(status) && !NURSING_TERMINAL.includes(n.substate as NursingSubstate);
    const allergies = (co.patient?.allergies ?? [])
      .filter((a: { status?: string }) => a.status !== "INACTIVE")
      .map((a: { substance: string; severity: string }) => ({ substance: a.substance, severity: a.severity }));
    const currentMeds = (co.patient?.currentMeds ?? []).map(
      (m: { name: string; dosage?: string | null; frequency?: string | null }) => ({
        name: m.name,
        dose: m.dosage,
        frequency: m.frequency,
      }),
    );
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
          currentMeds,
        }
      : null;
    const completedItemIds = new Set(
      (n.records ?? []).map((r: { orderItemId?: string | null }) => r.orderItemId).filter(Boolean),
    );
    const items = (co.items ?? []).map((item: any) => ({
      id: item.id,
      nameAr: item.nameAr,
      nameEn: item.nameEn,
      catalogCode: item.catalogCode,
      procedureId: item.procedureId,
      code: item.procedure?.code ?? item.catalogCode,
      quantity: item.quantity,
      instructions: item.instructions,
      completed: completedItemIds.has(item.id),
    }));
    return {
      id: n.id,
      clinicalOrderId: co.id,
      organizationId: n.organizationId,
      orderNumber: co.orderNumber,
      orderType: co.orderType,
      substate: n.substate,
      status,
      priority: co.priority,
      notes: includeDetail ? co.notes : undefined,
      version: co.version,
      createdAt: n.createdAt,
      encounterId: co.encounterId,
      actionable,
      patient,
      orderingDoctor: co.orderingDoctor,
      department: co.department,
      items,
      records: includeDetail
        ? (n.records ?? []).map((r: any) => ({
            id: r.id,
            orderItemId: r.orderItemId,
            procedureId: r.procedureId,
            procedureDone: r.procedureDone,
            medicationGiven: r.medicationGiven,
            notes: r.notes,
            startedAt: r.startedAt,
            endedAt: r.endedAt,
            createdAt: r.createdAt,
            nurse: r.nurse,
            orderItem: r.orderItem,
            procedure: r.procedure,
          }))
        : (n.records ?? []).map((r: any) => ({
            id: r.id,
            orderItemId: r.orderItemId,
            procedureDone: r.procedureDone,
            createdAt: r.createdAt,
          })),
    };
  }

  private assertProcessable(status: OrderStatus) {
    if (CORE_TERMINAL.includes(status)) {
      throw new BadRequestException(`Nursing work is not allowed on a ${status} order`);
    }
  }

  private assertSubstate(from: NursingSubstate, to: NursingSubstate) {
    if (!canTransition(NURSING_SUBSTATE_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition nursing substate ${from} → ${to}`);
    }
  }

  private appendTimeline(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    n: { id: string; clinicalOrder: { id: string; patientId: string; encounterId: string } },
    eventType: string,
    titles: { ar: string; en: string },
  ) {
    return this.timeline.append(
      {
        organizationId: user.organizationId!,
        patientId: n.clinicalOrder.patientId,
        encounterId: n.clinicalOrder.encounterId,
        eventType,
        titleAr: titles.ar,
        titleEn: titles.en,
        actorId: user.id,
        payload: { orderId: n.clinicalOrder.id, nursingOrderId: n.id },
      },
      tx,
    );
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
