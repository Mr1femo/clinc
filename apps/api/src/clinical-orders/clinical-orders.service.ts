import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EncounterStatus, OrderStatus, OrderType, PatientStatus, Prisma } from "@prisma/client";
import { ENGINE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { NumberingService } from "../common/numbering/numbering.service";
import { PatientAccessPolicy } from "../access/patient-access.policy";
import { AuditService } from "../common/outbox/audit.service";
import { TimelineService } from "../timeline/timeline.service";
import { AuthUser } from "../common/auth/auth-user";
import { OrderHandlerRegistry } from "./order-handler.registry";
import { CreateOrderInput, OrderItemInput } from "./order-handler";
import { ListClinicalOrdersQueryDto } from "./clinical-orders.dto";
import { presentPatient } from "../patients/patient.presenter";

const SATELLITE_FIELDS = ["labOrder", "pharmacyOrder", "nursingOrder", "radiologyOrder", "referralOrder"] as const;
const ORDER_TITLES: Record<string, { ar: string; en: string }> = {
  LAB: { ar: "إنشاء طلب مختبر", en: "Laboratory order created" },
  PHARMACY: { ar: "إنشاء وصفة طبية", en: "Prescription created" },
  NURSING: { ar: "إنشاء طلب تمريض", en: "Nursing order created" },
  RADIOLOGY: { ar: "إنشاء طلب أشعة", en: "Radiology order created" },
  REFERRAL: { ar: "إنشاء إحالة", en: "Referral created" },
  OTHER: { ar: "إنشاء طلب سريري", en: "Clinical order created" },
};

@Injectable()
export class ClinicalOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly access: PatientAccessPolicy,
    private readonly audit: AuditService,
    private readonly timeline: TimelineService,
    private readonly registry: OrderHandlerRegistry,
  ) {}

  async create(user: AuthUser, input: CreateOrderInput & { patientId?: string }) {
    const orgId = this.orgId(user);
    if (!input.items?.length) throw new BadRequestException("Order must have items");

    const doctor = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: orgId, isActive: true },
      select: { id: true, organizationId: true },
    });
    if (!doctor || doctor.organizationId !== orgId) {
      throw new BadRequestException("Doctor not found in this organization");
    }

    const encounter = await this.prisma.encounter.findFirst({
      where: { id: input.encounterId, organizationId: orgId },
      include: {
        patient: { select: { id: true, organizationId: true, status: true } },
        doctor: { select: { id: true, organizationId: true } },
      },
    });
    if (!encounter) throw new NotFoundException("Encounter not found");
    if (encounter.organizationId !== orgId) throw new NotFoundException("Encounter not found");
    if (encounter.patient.organizationId !== orgId) throw new NotFoundException("Encounter not found");
    if (encounter.patient.id !== encounter.patientId) throw new BadRequestException("Encounter does not belong to this patient");
    if (input.patientId && input.patientId !== encounter.patientId) {
      throw new BadRequestException("Encounter does not belong to this patient");
    }
    if (encounter.patient.status === PatientStatus.ARCHIVED) {
      throw new BadRequestException("Archived patient must be restored before clinical changes");
    }
    if (encounter.status !== EncounterStatus.IN_PROGRESS) {
      throw new BadRequestException("Orders can only be created on an IN_PROGRESS encounter");
    }
    if (encounter.doctor.organizationId !== orgId) {
      throw new BadRequestException("Doctor not found in this organization");
    }
    if (user.id !== encounter.doctorId) {
      throw new ForbiddenException("Only the treating doctor can modify this encounter");
    }
    await this.access.assert(user, encounter.patientId, "full");

    const handler = this.registry.get(input.orderType);
    if (!handler) throw new BadRequestException(`No handler for ${input.orderType}`);

    const department = await this.prisma.department.findFirst({
      where: { organizationId: orgId, type: handler.departmentType, isActive: true },
    });
    if (!department || department.organizationId !== orgId) {
      throw new BadRequestException("Target department not configured");
    }

    await this.assertCatalogItems(orgId, input.orderType, input.items);

    const order = await this.prisma.$transaction(async (tx) => {
      const orderNumber = await this.numbering.next(orgId, handler.sequenceKind, handler.prefix, tx);
      const created = await tx.clinicalOrder.create({
        data: {
          organizationId: orgId,
          orderNumber,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          orderingDoctorId: user.id,
          departmentId: department.id,
          orderType: input.orderType,
          priority: input.priority ?? "ROUTINE",
          notes: input.notes,
          items: {
            create: input.items.map((item) => ({
              catalogCode: item.catalogCode,
              nameAr: item.nameAr,
              nameEn: item.nameEn,
              quantity: item.quantity ?? 1,
              instructions: item.instructions,
              metadata: (item.metadata as Prisma.InputJsonValue) ?? undefined,
              labTestId: item.labTestId,
              medicationId: item.medicationId,
              procedureId: item.procedureId,
              radiologyStudyId: item.radiologyStudyId,
            })),
          },
          statusHistory: { create: { toStatus: "PENDING", actorId: user.id } },
        },
        include: { items: true, department: true },
      });
      await handler.onCreated(tx, created.id, input, user);
      const t = ORDER_TITLES[input.orderType] ?? ORDER_TITLES.OTHER;
      const timelineBase = {
        organizationId: orgId,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        actorId: user.id,
        payload: { orderId: created.id, orderNumber, orderType: input.orderType },
      };
      await this.timeline.append(
        {
          ...timelineBase,
          eventType: `order.created.${input.orderType}`,
          titleAr: `${t.ar} ${orderNumber}`,
          titleEn: `${t.en} ${orderNumber}`,
        },
        tx,
      );
      await this.timeline.append(
        {
          ...timelineBase,
          eventType: "clinical_order.created",
          titleAr: `${t.ar} ${orderNumber}`,
          titleEn: `${t.en} ${orderNumber}`,
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "clinical-order.created",
          entity: "ClinicalOrder",
          entityId: created.id,
          newJson: {
            orderId: created.id,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            orderType: input.orderType,
            priority: created.priority,
          },
        },
        tx,
      );
      return created;
    });
    return this.get(user, order.id);
  }

  async list(user: AuthUser, query: ListClinicalOrdersQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const clinical = this.hasClinicalOrderAccess(user);
    const where = this.buildWhere(user, orgId, query);
    const include = this.includeFor(clinical);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.clinicalOrder.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.clinicalOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(user, row)), total, page, pageSize };
  }

  /**
   * Pending orders for the current doctor.
   * - Legacy (no page/pageSize): array capped at 50
   * - Paginated (page and/or pageSize): { items, total, page, pageSize }
   */
  async pendingForDoctor(user: AuthUser, query: ListClinicalOrdersQueryDto = {}) {
    const orgId = this.orgId(user);
    const clinical = this.hasClinicalOrderAccess(user);
    const where: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderingDoctorId: user.id,
      status: { in: ["PENDING", "ACCEPTED", "IN_PROGRESS"] },
    };
    const include = this.includeFor(clinical);
    const paginate = query.page != null || query.pageSize != null;
    if (!paginate) {
      const rows = await this.prisma.clinicalOrder.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return rows.map((row) => this.present(user, row));
    }
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.clinicalOrder.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.clinicalOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(user, row)), total, page, pageSize };
  }

  async get(user: AuthUser, id: string) {
    const orgId = this.orgId(user);
    const clinical = this.hasClinicalOrderAccess(user);
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id, organizationId: orgId },
      include: this.includeFor(clinical),
    });
    if (!order) throw new NotFoundException();
    if (order.organizationId !== orgId) throw new NotFoundException();
    await this.access.assert(user, order.patientId, "limited");
    return this.present(user, order);
  }

  async cancel(user: AuthUser, id: string, reason?: string, expectedVersion?: number) {
    return this.transition(user, id, OrderStatus.CANCELLED, reason, expectedVersion);
  }

  async transition(
    user: AuthUser,
    id: string,
    toStatus: OrderStatus,
    reason?: string,
    expectedVersion?: number,
  ) {
    const orgId = this.orgId(user);
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id, organizationId: orgId },
      include: { patient: { select: { id: true, organizationId: true } } },
    });
    if (!order) throw new NotFoundException();
    if (order.organizationId !== orgId || order.patient.organizationId !== orgId) {
      throw new NotFoundException();
    }
    if (!canTransition(ENGINE_TRANSITIONS, order.status, toStatus)) {
      throw new BadRequestException(`Cannot transition ${order.status} → ${toStatus}`);
    }
    const isBreakGlass = user.roles.includes("SUPER_ADMIN") || user.roles.includes("CENTER_ADMIN");
    const deptRole = user.roles.some((r) =>
      ["LAB_TECH", "PHARMACIST", "NURSE", "RADIOLOGY_TECH", "REFERRAL_COORDINATOR"].includes(r),
    );
    const isReferralCoordinator =
      order.orderType === "REFERRAL" && user.roles.includes("REFERRAL_COORDINATOR");
    if (toStatus === "CANCELLED" || toStatus === "REJECTED") {
      const canRejectReferral = toStatus === "REJECTED" && isReferralCoordinator;
      if (order.orderingDoctorId !== user.id && !isBreakGlass && !canRejectReferral) {
        throw new ForbiddenException("Only the ordering doctor can cancel this order");
      }
    } else if (!deptRole && !isBreakGlass) {
      throw new ForbiddenException("Department staff must process this order");
    }
    if (expectedVersion != null && order.version !== expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.clinicalOrder.update({
        where: { id },
        data: {
          status: toStatus,
          version: { increment: 1 },
          completedAt: toStatus === "COMPLETED" ? new Date() : undefined,
          statusHistory: { create: { fromStatus: order.status, toStatus, actorId: user.id, reason } },
        },
      });
      const eventType = toStatus === "CANCELLED" ? "clinical_order.cancelled" : "clinical_order.status_changed";
      const titles =
        toStatus === "CANCELLED"
          ? { ar: `إلغاء الطلب ${order.orderNumber}`, en: `Order cancelled ${order.orderNumber}` }
          : {
              ar: `تغيير حالة الطلب ${order.orderNumber}`,
              en: `Order status changed ${order.orderNumber}`,
            };
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: order.patientId,
          encounterId: order.encounterId,
          eventType,
          titleAr: titles.ar,
          titleEn: titles.en,
          actorId: user.id,
          payload: { orderId: id, fromStatus: order.status, toStatus },
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: toStatus === "CANCELLED" ? "clinical-order.cancelled" : "clinical-order.transition",
          entity: "ClinicalOrder",
          entityId: id,
          previousJson: { orderId: id, previousStatus: order.status },
          newJson: {
            orderId: id,
            previousStatus: order.status,
            newStatus: toStatus,
            actorId: user.id,
          },
        },
        tx,
      );
      return row;
    });
    return updated;
  }

  private buildWhere(user: AuthUser, orgId: string, query: ListClinicalOrdersQueryDto): Prisma.ClinicalOrderWhereInput {
    const doctorId =
      user.roles.includes("DOCTOR") &&
      !user.roles.includes("SUPER_ADMIN") &&
      !user.roles.includes("CENTER_ADMIN")
        ? user.id
        : query.doctorId;
    const where: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.encounterId ? { encounterId: query.encounterId } : {}),
      ...(doctorId ? { orderingDoctorId: doctorId } : {}),
      ...(query.orderType ? { orderType: query.orderType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    };
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {
        ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
      };
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { orderNumber: { contains: q, mode: "insensitive" } },
        { patient: { mrn: { contains: q, mode: "insensitive" } } },
        { patient: { fullNameAr: { contains: q, mode: "insensitive" } } },
        { patient: { fullNameEn: { contains: q, mode: "insensitive" } } },
      ];
    }
    return where;
  }

  private async assertCatalogItems(orgId: string, orderType: OrderType, items: OrderItemInput[]) {
    for (const item of items) {
      if (item.labTestId) {
        if (orderType !== "LAB") throw new BadRequestException("labTestId is only valid on LAB orders");
        const row = await this.prisma.labTest.findFirst({
          where: { id: item.labTestId, organizationId: orgId, isActive: true },
        });
        if (!row) throw new BadRequestException("Laboratory catalog item not found in this organization");
      }
      if (item.medicationId) {
        if (orderType !== "PHARMACY") throw new BadRequestException("medicationId is only valid on PHARMACY orders");
        const row = await this.prisma.medication.findFirst({
          where: { id: item.medicationId, organizationId: orgId, isActive: true },
        });
        if (!row) throw new BadRequestException("Medication catalog item not found in this organization");
      }
      if (item.procedureId) {
        if (orderType !== "NURSING") throw new BadRequestException("procedureId is only valid on NURSING orders");
        const row = await this.prisma.nursingProcedure.findFirst({
          where: { id: item.procedureId, organizationId: orgId, isActive: true },
        });
        if (!row) throw new BadRequestException("Nursing catalog item not found in this organization");
      }
      if (item.radiologyStudyId) {
        if (orderType !== "RADIOLOGY") throw new BadRequestException("radiologyStudyId is only valid on RADIOLOGY orders");
        const row = await this.prisma.radiologyStudy.findFirst({
          where: { id: item.radiologyStudyId, organizationId: orgId, isActive: true },
        });
        if (!row) throw new BadRequestException("Radiology catalog item not found in this organization");
      }
    }
  }

  private includeFor(clinical: boolean): Prisma.ClinicalOrderInclude {
    return {
      items: clinical,
      department: true,
      orderingDoctor: { omit: { passwordHash: true as const } },
      encounter: { select: { id: true, status: true, doctorId: true, patientId: true, organizationId: true } },
      patient: clinical
        ? { include: { allergies: true } }
        : {
            select: {
              id: true,
              mrn: true,
              fullNameAr: true,
              fullNameEn: true,
              dateOfBirth: true,
              gender: true,
              phone: true,
              status: true,
              organizationId: true,
            },
          },
      statusHistory: clinical
        ? { include: { actor: { omit: { passwordHash: true as const } } }, orderBy: { createdAt: "asc" as const } }
        : false,
      labOrder: clinical,
      pharmacyOrder: clinical,
      nursingOrder: clinical,
      radiologyOrder: clinical,
      referralOrder: clinical,
    };
  }

  private present(user: AuthUser, order: any) {
    const patient = order.patient ? presentPatient(order.patient) : order.patient;
    const base = { ...order, patient };
    if (this.hasClinicalOrderAccess(user)) return base;
    const copy = { ...base };
    for (const key of SATELLITE_FIELDS) delete copy[key];
    delete copy.items;
    delete copy.statusHistory;
    delete copy.notes;
    if (copy.patient && typeof copy.patient === "object") {
      delete copy.patient.allergies;
      delete copy.patient.chronicConditions;
      delete copy.patient.currentMeds;
    }
    return copy;
  }

  /** Same clinical-chart rule as Encounter, plus department processors who already hold order:read. */
  private hasClinicalOrderAccess(user: AuthUser) {
    return (
      user.roles.includes("DOCTOR") ||
      user.roles.includes("NURSE") ||
      user.roles.includes("LAB_TECH") ||
      user.roles.includes("PHARMACIST") ||
      user.roles.includes("RADIOLOGY_TECH") ||
      user.roles.includes("REFERRAL_COORDINATOR") ||
      user.roles.includes("SUPER_ADMIN")
    );
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
