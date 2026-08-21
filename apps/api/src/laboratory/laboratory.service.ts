import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { LabSubstate, OrderStatus, Prisma, ResultFlag } from "@prisma/client";
import { LAB_SUBSTATE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { ClinicalOrdersService } from "../clinical-orders/clinical-orders.service";
import { AuthUser } from "../common/auth/auth-user";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { presentPatient } from "../patients/patient.presenter";
import {
  CollectSampleDto,
  EnterResultDto,
  LabActionDto,
  ListLabQueueQueryDto,
} from "./laboratory.dto";

const CORE_TERMINAL: OrderStatus[] = ["CANCELLED", "REJECTED", "COMPLETED"];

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
export class LaboratoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: ClinicalOrdersService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  catalog(orgId: string) {
    return this.prisma.labTest.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { code: "asc" },
    });
  }

  async queue(user: AuthUser, query: ListLabQueueQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.buildQueueWhere(orgId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.labOrder.findMany({
        where,
        include: this.queueInclude(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.labOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(row, false)), total, page, pageSize };
  }

  async get(user: AuthUser, clinicalOrderId: string) {
    const lab = await this.requireLab(clinicalOrderId, this.orgId(user));
    return this.present(lab, true);
  }

  async accept(user: AuthUser, clinicalOrderId: string, dto: LabActionDto = {}) {
    const orgId = this.orgId(user);
    const lab = await this.requireLab(clinicalOrderId, orgId);
    this.assertProcessable(lab.clinicalOrder.status);
    this.assertSubstate(lab.substate, "ACCEPTED");
    await this.orders.transition(user, clinicalOrderId, "ACCEPTED", undefined, dto.expectedVersion);
    await this.prisma.$transaction(async (tx) => {
      await tx.labOrder.update({
        where: { id: lab.id },
        data: { substate: "ACCEPTED", acceptedAt: new Date(), acceptedById: user.id },
      });
      await this.appendTimeline(
        tx,
        user,
        lab,
        "laboratory.accepted",
        { ar: "قبول طلب المختبر", en: "Laboratory order accepted" },
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "lab.accepted",
          entity: "LabOrder",
          entityId: lab.id,
          newJson: { labOrderId: lab.id, orderId: clinicalOrderId, encounterId: lab.clinicalOrder.encounterId },
        },
        tx,
      );
    });
    return this.get(user, clinicalOrderId);
  }

  async collectSample(user: AuthUser, clinicalOrderId: string, dto: CollectSampleDto = {}) {
    const orgId = this.orgId(user);
    const lab = await this.requireLab(clinicalOrderId, orgId);
    this.assertProcessable(lab.clinicalOrder.status);
    this.assertSubstate(lab.substate, "SAMPLE_COLLECTED");
    const specimenTypes = this.resolveSpecimenTypes(lab.clinicalOrder.items, dto.specimenType);
    await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS", undefined, dto.expectedVersion);
    await this.prisma.$transaction(async (tx) => {
      for (let i = 0; i < specimenTypes.length; i += 1) {
        await tx.labSample.create({
          data: {
            labOrderId: lab.id,
            specimenType: specimenTypes[i],
            barcode: i === 0 ? dto.barcode : undefined,
            collectedById: user.id,
          },
        });
      }
      await tx.labOrder.update({ where: { id: lab.id }, data: { substate: "SAMPLE_COLLECTED" } });
      const payload = {
        orderId: clinicalOrderId,
        labOrderId: lab.id,
        specimenTypes,
      };
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: lab.clinicalOrder.patientId,
          encounterId: lab.clinicalOrder.encounterId,
          eventType: "lab.sample-collected",
          titleAr: "تم سحب العينة",
          titleEn: "Sample collected",
          actorId: user.id,
          payload,
        },
        tx,
      );
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: lab.clinicalOrder.patientId,
          encounterId: lab.clinicalOrder.encounterId,
          eventType: "laboratory.sample_collected",
          titleAr: "تم سحب العينة",
          titleEn: "Sample collected",
          actorId: user.id,
          payload,
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "lab.sample-collected",
          entity: "LabOrder",
          entityId: lab.id,
          newJson: { labOrderId: lab.id, orderId: clinicalOrderId, encounterId: lab.clinicalOrder.encounterId, specimenTypes },
        },
        tx,
      );
    });
    return this.get(user, clinicalOrderId);
  }

  async startProcessing(user: AuthUser, clinicalOrderId: string, dto: LabActionDto = {}) {
    const orgId = this.orgId(user);
    const lab = await this.requireLab(clinicalOrderId, orgId);
    this.assertProcessable(lab.clinicalOrder.status);
    this.assertSubstate(lab.substate, "PROCESSING");
    if (dto.expectedVersion != null && lab.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.labOrder.update({ where: { id: lab.id }, data: { substate: "PROCESSING" } });
      await this.appendTimeline(
        tx,
        user,
        lab,
        "laboratory.processing",
        { ar: "بدء تحليل العينة", en: "Laboratory processing started" },
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "lab.processing",
          entity: "LabOrder",
          entityId: lab.id,
          newJson: { labOrderId: lab.id, orderId: clinicalOrderId, encounterId: lab.clinicalOrder.encounterId },
        },
        tx,
      );
    });
    return this.get(user, clinicalOrderId);
  }

  async enterResult(user: AuthUser, clinicalOrderId: string, dto: EnterResultDto) {
    const orgId = this.orgId(user);
    const lab = await this.requireLab(clinicalOrderId, orgId);
    this.assertProcessable(lab.clinicalOrder.status);
    this.assertSubstate(lab.substate, "RESULT_ENTERED");
    if (dto.expectedVersion != null && lab.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    this.assertResultItems(lab.clinicalOrder.items, dto);
    const latest = await this.prisma.labResult.findFirst({
      where: { labOrderId: lab.id },
      orderBy: { version: "desc" },
    });
    const tests = await this.prisma.labTest.findMany({ where: { organizationId: orgId } });
    const byId = Object.fromEntries(tests.map((t) => [t.id, t]));
    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.labResult.create({
        data: {
          organizationId: orgId,
          labOrderId: lab.id,
          patientId: lab.clinicalOrder.patientId,
          version: (latest?.version ?? 0) + 1,
          isAmendment: Boolean(latest),
          interpretation: dto.interpretation,
          enteredById: user.id,
          items: {
            create: dto.items.map((item) => {
              const test = item.labTestId ? byId[item.labTestId] : undefined;
              return {
                labTestId: item.labTestId,
                orderItemId: item.orderItemId,
                name: item.name,
                value: item.value,
                unit: item.unit ?? test?.unit,
                flag: this.resolveFlag(item, test),
                refLow: test?.refLow,
                refHigh: test?.refHigh,
              };
            }),
          },
        },
        include: { items: true },
      });
      await tx.labOrder.update({ where: { id: lab.id }, data: { substate: "RESULT_ENTERED" } });
      await this.appendTimeline(
        tx,
        user,
        lab,
        "laboratory.result_entered",
        { ar: "إدخال نتيجة المختبر", en: "Laboratory result entered" },
        { resultId: created.id, version: created.version },
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "lab-result.entered",
          entity: "LabResult",
          entityId: created.id,
          newJson: {
            resultId: created.id,
            labOrderId: lab.id,
            encounterId: lab.clinicalOrder.encounterId,
            version: created.version,
            itemCount: dto.items.length,
          },
        },
        tx,
      );
      return created;
    });
    return result;
  }

  async verify(user: AuthUser, clinicalOrderId: string, dto: LabActionDto = {}) {
    const orgId = this.orgId(user);
    const lab = await this.requireLab(clinicalOrderId, orgId);
    this.assertProcessable(lab.clinicalOrder.status);
    if (lab.clinicalOrder.status !== "IN_PROGRESS") {
      throw new BadRequestException("Clinical order must be IN_PROGRESS to verify");
    }
    this.assertSubstate(lab.substate, "VERIFIED");
    const result = [...(lab.results ?? [])].sort((a, b) => b.version - a.version)[0];
    if (!result) throw new BadRequestException("No result to verify");
    await this.orders.transition(user, clinicalOrderId, "COMPLETED", undefined, dto.expectedVersion);
    await this.prisma.$transaction(async (tx) => {
      await tx.labResult.update({
        where: { id: result.id },
        data: { verifiedById: user.id, verifiedAt: new Date() },
      });
      await tx.labOrder.update({ where: { id: lab.id }, data: { substate: "VERIFIED" } });
      const payload = {
        orderId: clinicalOrderId,
        labOrderId: lab.id,
        resultId: result.id,
        version: result.version,
      };
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: lab.clinicalOrder.patientId,
          encounterId: lab.clinicalOrder.encounterId,
          eventType: "lab.result-verified",
          titleAr: "اعتماد نتيجة المختبر",
          titleEn: "Laboratory result verified",
          actorId: user.id,
          payload,
        },
        tx,
      );
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: lab.clinicalOrder.patientId,
          encounterId: lab.clinicalOrder.encounterId,
          eventType: "laboratory.result_verified",
          titleAr: "اعتماد نتيجة المختبر",
          titleEn: "Laboratory result verified",
          actorId: user.id,
          payload,
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "lab-result.verified",
          entity: "LabResult",
          entityId: result.id,
          newJson: {
            resultId: result.id,
            labOrderId: lab.id,
            version: result.version,
            verifiedById: user.id,
          },
        },
        tx,
      );
      const critical = (result.items ?? []).some((i) => i.flag === "CRITICAL");
      await this.outbox.enqueue(
        orgId,
        critical ? "CriticalResultAvailable" : "LabResultVerified",
        {
          orderId: clinicalOrderId,
          resultId: result.id,
          doctorId: lab.clinicalOrder.orderingDoctorId,
          patientId: lab.clinicalOrder.patientId,
        },
        tx,
      );
    });
    return this.get(user, clinicalOrderId);
  }

  private buildQueueWhere(orgId: string, query: ListLabQueueQueryDto): Prisma.LabOrderWhereInput {
    const clinical: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderType: "LAB",
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.doctorId ? { orderingDoctorId: query.doctorId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    };
    if (query.q?.trim()) {
      const q = query.q.trim();
      clinical.OR = [
        { orderNumber: { contains: q, mode: "insensitive" } },
        { patient: { mrn: { contains: q, mode: "insensitive" } } },
        { patient: { fullNameAr: { contains: q, mode: "insensitive" } } },
        { patient: { fullNameEn: { contains: q, mode: "insensitive" } } },
        { items: { some: { OR: [{ nameAr: { contains: q, mode: "insensitive" } }, { nameEn: { contains: q, mode: "insensitive" } }, { catalogCode: { contains: q, mode: "insensitive" } }] } } },
      ];
    }
    const where: Prisma.LabOrderWhereInput = {
      organizationId: orgId,
      clinicalOrder: clinical,
      ...(query.substate ? { substate: query.substate } : {}),
    };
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
      samples: { orderBy: { collectedAt: "asc" as const } },
      results: { include: { items: true }, orderBy: { version: "desc" as const } },
      acceptedBy: { select: { id: true, fullNameAr: true, fullNameEn: true } },
      clinicalOrder: {
        include: {
          patient: { select: PATIENT_QUEUE_SELECT },
          orderingDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          department: { select: { id: true, nameAr: true, nameEn: true, type: true } },
          items: { include: { labTest: { select: { id: true, code: true, specimenType: true, unit: true, refLow: true, refHigh: true } } } },
        },
      },
    };
  }

  private async requireLab(clinicalOrderId: string, orgId: string) {
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id: clinicalOrderId, organizationId: orgId },
      select: { id: true, orderType: true, organizationId: true },
    });
    if (!order) throw new NotFoundException();
    if (order.orderType !== "LAB") throw new BadRequestException("Not a laboratory order");
    const lab = await this.prisma.labOrder.findFirst({
      where: {
        clinicalOrderId,
        organizationId: orgId,
        clinicalOrder: { organizationId: orgId, orderType: "LAB" },
      },
      include: this.queueInclude(),
    });
    if (!lab) throw new NotFoundException();
    if (lab.organizationId !== orgId || lab.clinicalOrder.organizationId !== orgId) {
      throw new NotFoundException();
    }
    return lab;
  }

  private present(lab: any, includeResults: boolean) {
    const co = lab.clinicalOrder;
    const status: OrderStatus = co.status;
    const actionable = !CORE_TERMINAL.includes(status) && lab.substate !== "VERIFIED";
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
    return {
      id: lab.id,
      clinicalOrderId: co.id,
      organizationId: lab.organizationId,
      orderNumber: co.orderNumber,
      orderType: co.orderType,
      substate: lab.substate,
      status,
      priority: co.priority,
      notes: includeResults ? co.notes : undefined,
      version: co.version,
      createdAt: lab.createdAt,
      acceptedAt: lab.acceptedAt,
      acceptedBy: lab.acceptedBy ?? null,
      actionable,
      patient,
      encounterId: co.encounterId,
      orderingDoctor: co.orderingDoctor,
      department: co.department,
      items: (co.items ?? []).map((item: any) => ({
        id: item.id,
        nameAr: item.nameAr,
        nameEn: item.nameEn,
        catalogCode: item.catalogCode,
        labTestId: item.labTestId,
        specimenType: item.labTest?.specimenType ?? null,
        unit: item.labTest?.unit ?? null,
        refLow: item.labTest?.refLow ?? null,
        refHigh: item.labTest?.refHigh ?? null,
      })),
      samples: lab.samples ?? [],
      results: includeResults ? lab.results ?? [] : (lab.results ?? []).map((r: any) => ({
        id: r.id,
        version: r.version,
        verifiedAt: r.verifiedAt,
        itemCount: r.items?.length ?? 0,
      })),
    };
  }

  private resolveSpecimenTypes(items: Array<{ labTest?: { specimenType?: string | null } | null }>, fallback?: string) {
    const fromCatalog = [
      ...new Set(
        items.map((i) => i.labTest?.specimenType?.trim()).filter((v): v is string => Boolean(v)),
      ),
    ];
    if (fromCatalog.length) return fromCatalog;
    if (fallback?.trim()) return [fallback.trim()];
    throw new BadRequestException("Specimen type is required when catalog tests do not define one");
  }

  private assertResultItems(
    orderItems: Array<{ id: string; labTestId?: string | null }>,
    dto: EnterResultDto,
  ) {
    const catalogBacked = orderItems.some((i) => i.labTestId);
    const ids = new Set(orderItems.map((i) => i.id));
    const testIds = new Set(orderItems.map((i) => i.labTestId).filter(Boolean));
    for (const item of dto.items) {
      if (catalogBacked) {
        const onOrder =
          (item.orderItemId && ids.has(item.orderItemId)) || (item.labTestId && testIds.has(item.labTestId));
        if (!onOrder) throw new BadRequestException("Result item must reference a test on this laboratory order");
      } else if (item.orderItemId && !ids.has(item.orderItemId)) {
        throw new BadRequestException("Result item does not belong to this order");
      }
    }
  }

  private resolveFlag(
    item: { flag?: ResultFlag; value: string },
    test?: { refLow?: Prisma.Decimal | number | null; refHigh?: Prisma.Decimal | number | null } | null,
  ): ResultFlag {
    if (item.flag) return item.flag;
    const n = Number(item.value);
    if (Number.isNaN(n) || !test) return "NORMAL";
    const low = test.refLow != null ? Number(test.refLow) : undefined;
    const high = test.refHigh != null ? Number(test.refHigh) : undefined;
    if (high != null && n > high) return "HIGH";
    if (low != null && n < low) return "LOW";
    return "NORMAL";
  }

  private assertProcessable(status: OrderStatus) {
    if (CORE_TERMINAL.includes(status)) {
      throw new BadRequestException(`Laboratory work is not allowed on a ${status} order`);
    }
  }

  private assertSubstate(from: LabSubstate, to: LabSubstate) {
    if (!canTransition(LAB_SUBSTATE_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition laboratory substate ${from} → ${to}`);
    }
  }

  private appendTimeline(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    lab: { id: string; clinicalOrder: { id: string; patientId: string; encounterId: string } },
    eventType: string,
    titles: { ar: string; en: string },
    extra: Record<string, unknown> = {},
  ) {
    return this.timeline.append(
      {
        organizationId: user.organizationId!,
        patientId: lab.clinicalOrder.patientId,
        encounterId: lab.clinicalOrder.encounterId,
        eventType,
        titleAr: titles.ar,
        titleEn: titles.en,
        actorId: user.id,
        payload: { orderId: lab.clinicalOrder.id, labOrderId: lab.id, ...extra },
      },
      tx,
    );
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
