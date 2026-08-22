import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { OrderStatus, PharmacySubstate, Prisma } from "@prisma/client";
import { PHARMACY_SUBSTATE_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { ClinicalOrdersService } from "../clinical-orders/clinical-orders.service";
import { AuthUser } from "../common/auth/auth-user";
import { TimelineService } from "../timeline/timeline.service";
import { AuditService } from "../common/outbox/audit.service";
import { OutboxService } from "../common/outbox/outbox.service";
import { presentPatient } from "../patients/patient.presenter";
import { DispenseDto, ListPharmacyQueueQueryDto, PharmacyActionDto, RestockLotDto } from "./pharmacy.dto";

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
  allergies: { select: { substance: true, severity: true, status: true } },
} as const;

@Injectable()
export class PharmacyService {
  private readonly logger = new Logger(PharmacyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: ClinicalOrdersService,
    private readonly timeline: TimelineService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  catalog(orgId: string) {
    return this.prisma.medication.findMany({
      where: { organizationId: orgId, isActive: true },
      select: {
        id: true,
        organizationId: true,
        code: true,
        nameAr: true,
        nameEn: true,
        form: true,
        strength: true,
        unit: true,
        lowStockThreshold: true,
        isActive: true,
      },
      orderBy: { nameEn: "asc" },
    });
  }

  async queue(user: AuthUser, query: ListPharmacyQueueQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.buildQueueWhere(orgId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.pharmacyOrder.findMany({
        where,
        include: this.queueInclude(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.pharmacyOrder.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(row, false)), total, page, pageSize };
  }

  async get(user: AuthUser, clinicalOrderId: string) {
    const orgId = this.orgId(user);
    const rx = await this.requirePharmacy(clinicalOrderId, orgId);
    const presented = this.present(rx, true);
    const medicationIds = [...new Set(rx.items.map((item) => item.medicationId).filter((id): id is string => Boolean(id)))];
    const lots = medicationIds.length
      ? await this.prisma.inventoryLot.findMany({
          where: { medicationId: { in: medicationIds }, medication: { organizationId: orgId } },
          orderBy: { expiryDate: "asc" },
          select: { id: true, medicationId: true, batchNumber: true, expiryDate: true, quantity: true },
        })
      : [];
    const today = this.startOfTodayUtc();
    return {
      ...presented,
      availableLots: lots.map((lot) => ({ ...lot, expired: lot.expiryDate < today })),
    };
  }

  async startProcessing(user: AuthUser, clinicalOrderId: string, dto: PharmacyActionDto = {}) {
    const orgId = this.orgId(user);
    const rx = await this.requirePharmacy(clinicalOrderId, orgId);
    this.assertProcessable(rx.clinicalOrder.status);
    this.assertSubstate(rx.substate, "PROCESSING");
    if (rx.clinicalOrder.status === "PENDING") {
      await this.orders.transition(user, clinicalOrderId, "ACCEPTED", undefined, dto.expectedVersion);
    } else if (rx.clinicalOrder.status === "ACCEPTED") {
      if (dto.expectedVersion != null && rx.clinicalOrder.version !== dto.expectedVersion) {
        throw new BadRequestException("Order was updated by another user");
      }
    } else {
      throw new BadRequestException(`Cannot process a ${rx.clinicalOrder.status} clinical order`);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.pharmacyOrder.update({
          where: { id: rx.id },
          data: { substate: "PROCESSING", processedAt: new Date(), processedById: user.id },
        });
        await this.appendTimeline(tx, user, rx, "pharmacy.processed", {
          ar: "بدء تجهيز الوصفة",
          en: "Pharmacy order processing started",
        });
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "pharmacy.processed",
            entity: "PharmacyOrder",
            entityId: rx.id,
            newJson: {
              pharmacyOrderId: rx.id,
              clinicalOrderId,
              encounterId: rx.clinicalOrder.encounterId,
            },
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error(
        { clinicalOrderId, pharmacyOrderId: rx.id, err: String(err) },
        "Pharmacy process update failed after ClinicalOrder transition",
      );
      throw err;
    }
    return this.get(user, clinicalOrderId);
  }

  async dispense(user: AuthUser, clinicalOrderId: string, dto: DispenseDto) {
    const orgId = this.orgId(user);
    const rx = await this.requirePharmacy(clinicalOrderId, orgId);
    this.assertProcessable(rx.clinicalOrder.status);
    if (dto.expectedVersion != null && rx.clinicalOrder.version !== dto.expectedVersion) {
      throw new BadRequestException("Order was updated by another user");
    }

    const itemById = new Map(rx.items.map((item) => [item.id, item]));
    const requestedByItem = new Map<string, number>();
    const requestedByLot = new Map<string, number>();
    for (const line of dto.items) {
      if (line.quantity < 1) throw new BadRequestException("Dispense quantity must be greater than zero");
      const item = itemById.get(line.pharmacyOrderItemId);
      if (!item) throw new BadRequestException("Dispense item does not belong to this order");
      requestedByItem.set(item.id, (requestedByItem.get(item.id) ?? 0) + line.quantity);
      requestedByLot.set(line.lotId, (requestedByLot.get(line.lotId) ?? 0) + line.quantity);
    }
    for (const [itemId, qty] of requestedByItem) {
      const item = itemById.get(itemId)!;
      const remaining = item.quantity - item.quantityDispensed;
      if (qty > remaining) throw new BadRequestException("Cannot dispense more than remaining quantity");
    }

    const lotIds = [...requestedByLot.keys()];
    const lots = await this.prisma.inventoryLot.findMany({
      where: { id: { in: lotIds } },
      include: { medication: { select: { id: true, organizationId: true } } },
    });
    const lotById = new Map(lots.map((lot) => [lot.id, lot]));
    const today = this.startOfTodayUtc();
    for (const [lotId, qty] of requestedByLot) {
      const lot = lotById.get(lotId);
      if (!lot || lot.medication.organizationId !== orgId) throw new NotFoundException("Lot not found");
      if (lot.expiryDate < today) throw new BadRequestException("Lot is expired");
      const itemIds = dto.items.filter((line) => line.lotId === lotId).map((line) => line.pharmacyOrderItemId);
      for (const itemId of itemIds) {
        const item = itemById.get(itemId)!;
        if (!item.medicationId) throw new BadRequestException("Item is not linked to a catalog medication");
        if (lot.medicationId !== item.medicationId) {
          throw new BadRequestException("Lot does not belong to this medication");
        }
      }
      if (lot.quantity < qty) throw new BadRequestException("Insufficient stock");
    }

    const nextSubstate = this.nextDispenseSubstate(rx.items, requestedByItem);
    this.assertSubstate(rx.substate, nextSubstate);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "PharmacyOrder" WHERE id = ${rx.id} FOR UPDATE`;
        for (const [lotId, qty] of requestedByLot) {
          const n = await tx.$executeRaw`
            UPDATE "InventoryLot"
            SET "quantity" = "quantity" - ${qty}, "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = ${lotId} AND "quantity" >= ${qty}
          `;
          if (n !== 1) throw new BadRequestException("Insufficient stock");
        }
        for (const [itemId, qty] of requestedByItem) {
          const n = await tx.$executeRaw`
            UPDATE "PharmacyOrderItem"
            SET "quantityDispensed" = "quantityDispensed" + ${qty}
            WHERE "id" = ${itemId} AND "quantityDispensed" + ${qty} <= "quantity"
          `;
          if (n !== 1) throw new BadRequestException("Cannot dispense more than remaining quantity");
        }
        await tx.dispense.create({
          data: {
            pharmacyOrderId: rx.id,
            pharmacistId: user.id,
            notes: dto.notes,
            items: {
              create: dto.items.map((line) => ({
                lotId: line.lotId,
                quantity: line.quantity,
                pharmacyOrderItemId: line.pharmacyOrderItemId,
                orderItemId: itemById.get(line.pharmacyOrderItemId)?.orderItemId,
              })),
            },
          },
        });
        await tx.pharmacyOrder.update({ where: { id: rx.id }, data: { substate: nextSubstate } });
        const fully = nextSubstate === "FULLY_DISPENSED";
        await this.appendTimeline(
          tx,
          user,
          rx,
          fully ? "pharmacy.dispensed" : "pharmacy.partial-dispense",
          fully
            ? { ar: "صرف الوصفة بالكامل", en: "Prescription dispensed" }
            : { ar: "صرف جزئي للوصفة", en: "Prescription partially dispensed" },
        );
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: fully ? "pharmacy.dispensed" : "pharmacy.partial-dispense",
            entity: "PharmacyOrder",
            entityId: rx.id,
            newJson: {
              pharmacyOrderId: rx.id,
              clinicalOrderId,
              encounterId: rx.clinicalOrder.encounterId,
              fullyDispensed: fully,
              lineCount: dto.items.length,
            },
          },
          tx,
        );
        if (fully) {
          await this.outbox.enqueue(
            orgId,
            "PrescriptionDispensed",
            { orderId: clinicalOrderId, doctorId: rx.clinicalOrder.orderingDoctorId },
            tx,
          );
        } else {
          await this.outbox.enqueue(
            orgId,
            "PrescriptionPartiallyDispensed",
            { orderId: clinicalOrderId, doctorId: rx.clinicalOrder.orderingDoctorId },
            tx,
          );
        }
      });
    } catch (err) {
      this.logger.error(
        { clinicalOrderId, pharmacyOrderId: rx.id, err: String(err) },
        "Pharmacy dispense transaction failed",
      );
      throw err;
    }

    await this.syncClinicalOrderAfterDispense(user, clinicalOrderId, nextSubstate === "FULLY_DISPENSED", rx.clinicalOrder.status);
    return this.get(user, clinicalOrderId);
  }

  async restock(user: AuthUser, dto: RestockLotDto) {
    const orgId = this.orgId(user);
    const med = await this.prisma.medication.findFirst({
      where: { id: dto.medicationId, organizationId: orgId },
    });
    if (!med) throw new NotFoundException();
    const expiryDate = new Date(dto.expiryDate);
    if (Number.isNaN(expiryDate.getTime()) || expiryDate < this.startOfTodayUtc()) {
      throw new BadRequestException("Cannot restock an expired lot");
    }
    const existing = await this.prisma.inventoryLot.findUnique({
      where: { medicationId_batchNumber: { medicationId: dto.medicationId, batchNumber: dto.batchNumber } },
      include: { medication: { select: { organizationId: true } } },
    });
    if (existing) {
      if (existing.medication.organizationId !== orgId) throw new NotFoundException();
      if (existing.expiryDate < this.startOfTodayUtc()) {
        throw new BadRequestException("Cannot restock an expired lot");
      }
    }
    const lot = existing
      ? await this.prisma.inventoryLot.update({
          where: { id: existing.id },
          data: { quantity: { increment: dto.quantity }, expiryDate },
        })
      : await this.prisma.inventoryLot.create({
          data: {
            medicationId: dto.medicationId,
            batchNumber: dto.batchNumber,
            expiryDate,
            quantity: dto.quantity,
          },
        });
    await this.audit.log({
      organizationId: orgId,
      userId: user.id,
      action: "pharmacy.restocked",
      entity: "InventoryLot",
      entityId: lot.id,
      newJson: { medicationId: dto.medicationId, batchId: lot.id },
    });
    return lot;
  }

  inventory(orgId: string) {
    return this.prisma.medication.findMany({
      where: { organizationId: orgId },
      include: { lots: { orderBy: { expiryDate: "asc" } } },
      orderBy: { nameEn: "asc" },
    });
  }

  private async syncClinicalOrderAfterDispense(
    user: AuthUser,
    clinicalOrderId: string,
    fully: boolean,
    currentStatus: OrderStatus,
  ) {
    try {
      if (fully) {
        if (currentStatus === "ACCEPTED") {
          await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS");
          await this.orders.transition(user, clinicalOrderId, "COMPLETED");
        } else if (currentStatus === "IN_PROGRESS") {
          await this.orders.transition(user, clinicalOrderId, "COMPLETED");
        } else {
          throw new BadRequestException(`Cannot complete clinical order from ${currentStatus}`);
        }
      } else if (currentStatus === "ACCEPTED") {
        await this.orders.transition(user, clinicalOrderId, "IN_PROGRESS");
      }
    } catch (err) {
      this.logger.error(
        { clinicalOrderId, fully, currentStatus, err: String(err) },
        "Pharmacy dispense succeeded but ClinicalOrder transition failed",
      );
      throw err;
    }
  }

  private nextDispenseSubstate(
    items: Array<{ id: string; quantity: number; quantityDispensed: number }>,
    requestedByItem: Map<string, number>,
  ): PharmacySubstate {
    const fully = items.every((item) => item.quantityDispensed + (requestedByItem.get(item.id) ?? 0) >= item.quantity);
    return fully ? "FULLY_DISPENSED" : "PARTIALLY_DISPENSED";
  }

  private buildQueueWhere(orgId: string, query: ListPharmacyQueueQueryDto): Prisma.PharmacyOrderWhereInput {
    const clinical: Prisma.ClinicalOrderWhereInput = {
      organizationId: orgId,
      orderType: "PHARMACY",
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.doctorId ? { orderingDoctorId: query.doctorId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    };
    const where: Prisma.PharmacyOrderWhereInput = {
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
        { items: { some: { medicationName: { contains: q, mode: "insensitive" } } } },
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
      processedBy: { select: { id: true, fullNameAr: true, fullNameEn: true } },
      items: { include: { medication: { select: { id: true, code: true, nameAr: true, nameEn: true, form: true, strength: true, unit: true } } } },
      dispenses: {
        orderBy: { createdAt: "asc" as const },
        include: {
          pharmacist: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          items: { include: { lot: { select: { id: true, batchNumber: true, expiryDate: true } } } },
        },
      },
      clinicalOrder: {
        include: {
          patient: { select: PATIENT_QUEUE_SELECT },
          orderingDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
          department: { select: { id: true, nameAr: true, nameEn: true, type: true } },
        },
      },
    };
  }

  private async requirePharmacy(clinicalOrderId: string, orgId: string) {
    const order = await this.prisma.clinicalOrder.findFirst({
      where: { id: clinicalOrderId, organizationId: orgId },
      select: { id: true, orderType: true, organizationId: true },
    });
    if (!order) throw new NotFoundException();
    if (order.orderType !== "PHARMACY") throw new BadRequestException("Not a pharmacy order");
    const rx = await this.prisma.pharmacyOrder.findFirst({
      where: {
        clinicalOrderId,
        organizationId: orgId,
        clinicalOrder: { organizationId: orgId, orderType: "PHARMACY" },
      },
      include: this.queueInclude(),
    });
    if (!rx) throw new NotFoundException();
    if (rx.organizationId !== orgId || rx.clinicalOrder.organizationId !== orgId) {
      throw new NotFoundException();
    }
    return rx;
  }

  private present(rx: any, includeDetail: boolean) {
    const co = rx.clinicalOrder;
    const status: OrderStatus = co.status;
    const actionable = !CORE_TERMINAL.includes(status) && rx.substate !== "FULLY_DISPENSED" && rx.substate !== "CANCELLED" && rx.substate !== "REJECTED";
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
    const items = (rx.items ?? []).map((item: any) => ({
      id: item.id,
      orderItemId: item.orderItemId,
      medicationId: item.medicationId,
      medicationName: item.medicationName,
      nameAr: item.medication?.nameAr ?? item.medicationName,
      nameEn: item.medication?.nameEn ?? item.medicationName,
      code: item.medication?.code ?? null,
      dosage: item.dosage,
      frequency: item.frequency,
      duration: item.duration,
      quantity: item.quantity,
      quantityDispensed: item.quantityDispensed,
      remainingQuantity: Math.max(0, item.quantity - item.quantityDispensed),
      instructions: item.instructions,
    }));
    return {
      id: rx.id,
      clinicalOrderId: co.id,
      organizationId: rx.organizationId,
      orderNumber: co.orderNumber,
      orderType: co.orderType,
      substate: rx.substate,
      status,
      priority: co.priority,
      notes: includeDetail ? co.notes : undefined,
      version: co.version,
      createdAt: rx.createdAt,
      processedAt: rx.processedAt,
      processedBy: rx.processedBy ?? null,
      actionable,
      patient,
      encounterId: co.encounterId,
      orderingDoctor: co.orderingDoctor,
      department: co.department,
      items,
      dispenses: includeDetail
        ? (rx.dispenses ?? []).map((d: any) => ({
            id: d.id,
            createdAt: d.createdAt,
            pharmacist: d.pharmacist,
            items: (d.items ?? []).map((line: any) => ({
              id: line.id,
              quantity: line.quantity,
              pharmacyOrderItemId: line.pharmacyOrderItemId,
              lot: line.lot ? { id: line.lot.id, batchNumber: line.lot.batchNumber, expiryDate: line.lot.expiryDate } : null,
            })),
          }))
        : [],
    };
  }

  private assertProcessable(status: OrderStatus) {
    if (CORE_TERMINAL.includes(status)) {
      throw new BadRequestException(`Pharmacy work is not allowed on a ${status} order`);
    }
  }

  private assertSubstate(from: PharmacySubstate, to: PharmacySubstate) {
    if (!canTransition(PHARMACY_SUBSTATE_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition pharmacy substate ${from} → ${to}`);
    }
  }

  private appendTimeline(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    rx: { id: string; clinicalOrder: { id: string; patientId: string; encounterId: string } },
    eventType: string,
    titles: { ar: string; en: string },
  ) {
    return this.timeline.append(
      {
        organizationId: user.organizationId!,
        patientId: rx.clinicalOrder.patientId,
        encounterId: rx.clinicalOrder.encounterId,
        eventType,
        titleAr: titles.ar,
        titleEn: titles.en,
        actorId: user.id,
        payload: { orderId: rx.clinicalOrder.id, pharmacyOrderId: rx.id },
      },
      tx,
    );
  }

  private startOfTodayUtc() {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
