import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InvoiceStatus, PaymentMethod, Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma/prisma.service";
import { NumberingService } from "../common/numbering/numbering.service";
import { AuthUser } from "../common/auth/auth-user";
import { AuditService } from "../common/outbox/audit.service";
import { IsArray, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

export class InvoiceItemDto {
  @IsString()
  description: string;
  @IsNumber()
  @Min(0)
  unitPrice: number;
  @IsOptional()
  @IsNumber()
  quantity?: number;
  @IsOptional()
  @IsString()
  orderId?: string;
}

export class CreateInvoiceDto {
  @IsString()
  patientId: string;
  @IsOptional()
  @IsString()
  encounterId?: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items: InvoiceItemDto[];
}

export class PaymentDto {
  @IsNumber()
  @Min(0.01)
  amount: number;
  @IsEnum(PaymentMethod)
  method: PaymentMethod;
  @IsOptional()
  @IsString()
  notes?: string;
}

/** OUTSTANDING = ISSUED | PARTIALLY_PAID (open AR). */
export const INVOICE_LIST_STATUS = [
  "OUTSTANDING",
  "DRAFT",
  "ISSUED",
  "PARTIALLY_PAID",
  "PAID",
  "VOID",
] as const;

export class ListInvoicesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
  @IsOptional()
  @IsIn(INVOICE_LIST_STATUS)
  status?: (typeof INVOICE_LIST_STATUS)[number];
}

type InvoiceLockRow = {
  id: string;
  status: InvoiceStatus;
  total: Prisma.Decimal;
  paid: Prisma.Decimal;
  invoiceNumber: string;
};

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
  ) {}

  priceList(orgId: string) {
    return this.prisma.priceListItem.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { code: "asc" },
      take: 500,
    });
  }

  private listWhere(orgId: string, query: ListInvoicesQueryDto): Prisma.InvoiceWhereInput {
    const where: Prisma.InvoiceWhereInput = { organizationId: orgId };
    if (query.status === "OUTSTANDING") {
      where.status = { in: ["ISSUED", "PARTIALLY_PAID"] };
    } else if (query.status) {
      where.status = query.status;
    }
    return where;
  }

  private listInclude() {
    return {
      patient: {
        select: {
          id: true,
          mrn: true,
          fullNameAr: true,
          fullNameEn: true,
        },
      },
      items: true,
      payments: true,
    } as const;
  }

  /**
   * Invoice list — backward compatible:
   * - No page/pageSize → array (take 100), legacy contract
   * - With page/pageSize → { items, total, page, pageSize }
   * Server-side status / OUTSTANDING filter applies in both modes.
   */
  async list(orgId: string, query: ListInvoicesQueryDto = {}) {
    const where = this.listWhere(orgId, query);
    const include = this.listInclude();
    const paginate = query.page != null || query.pageSize != null;
    if (!paginate) {
      return this.prisma.invoice.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    }
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async create(user: AuthUser, dto: CreateInvoiceDto) {
    const orgId = user.organizationId!;
    const patient = await this.prisma.patient.findFirst({
      where: { id: dto.patientId, organizationId: orgId },
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found in organization");

    if (dto.encounterId) {
      const encounter = await this.prisma.encounter.findFirst({
        where: { id: dto.encounterId, organizationId: orgId, patientId: dto.patientId },
        select: { id: true },
      });
      if (!encounter) throw new NotFoundException("Encounter not found for patient in organization");
    }

    const total = dto.items.reduce((s, i) => s + i.unitPrice * (i.quantity ?? 1), 0);
    const invoice = await this.prisma.$transaction(async (tx) => {
      const invoiceNumber = await this.numbering.next(orgId, "INV", "INV", tx);
      const created = await tx.invoice.create({
        data: {
          organizationId: orgId,
          invoiceNumber,
          patientId: dto.patientId,
          encounterId: dto.encounterId,
          status: "ISSUED",
          total,
          createdById: user.id,
          items: {
            create: dto.items.map((i) => ({
              description: i.description,
              unitPrice: i.unitPrice,
              quantity: i.quantity ?? 1,
              orderId: i.orderId,
            })),
          },
        },
        include: this.listInclude(),
      });
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "invoice.created",
          entity: "Invoice",
          entityId: created.id,
          newJson: {
            invoiceNumber,
            total,
            itemCount: dto.items.length,
            status: "ISSUED",
          },
        },
        tx,
      );
      return created;
    });
    return invoice;
  }

  async pay(user: AuthUser, invoiceId: string, dto: PaymentDto) {
    const orgId = user.organizationId!;
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<InvoiceLockRow[]>`
        SELECT id, status, total, paid, "invoiceNumber"
        FROM "Invoice"
        WHERE id = ${invoiceId} AND "organizationId" = ${orgId}
        FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException();
      const invoice = rows[0];
      if (invoice.status === "VOID" || invoice.status === "PAID" || invoice.status === "DRAFT") {
        throw new BadRequestException("Invoice cannot accept payment");
      }
      const total = Number(invoice.total);
      const previousPaid = Number(invoice.paid);
      const nextPaid = previousPaid + dto.amount;
      if (nextPaid > total + 0.001) {
        throw new BadRequestException("Payment exceeds balance");
      }
      const status: InvoiceStatus = nextPaid >= total - 0.001 ? "PAID" : "PARTIALLY_PAID";

      await tx.payment.create({
        data: {
          invoiceId,
          amount: dto.amount,
          method: dto.method,
          receivedById: user.id,
          notes: dto.notes,
        },
      });

      const updated = await tx.invoice.update({
        where: { id: invoiceId },
        data: { paid: nextPaid, status },
        include: this.listInclude(),
      });

      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "payment.recorded",
          entity: "Invoice",
          entityId: invoiceId,
          previousJson: {
            invoiceNumber: invoice.invoiceNumber,
            status: invoice.status,
            paid: previousPaid,
          },
          newJson: {
            invoiceNumber: invoice.invoiceNumber,
            amount: dto.amount,
            method: dto.method,
            paid: nextPaid,
            status,
          },
        },
        tx,
      );
      return updated;
    });
  }

  async voidInvoice(user: AuthUser, invoiceId: string) {
    const orgId = user.organizationId!;
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<InvoiceLockRow[]>`
        SELECT id, status, total, paid, "invoiceNumber"
        FROM "Invoice"
        WHERE id = ${invoiceId} AND "organizationId" = ${orgId}
        FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException();
      const invoice = rows[0];
      if (invoice.status === "VOID") {
        throw new BadRequestException("Invoice is already void");
      }
      if (invoice.status === "PAID") {
        throw new BadRequestException("Paid invoice cannot be voided");
      }

      const updated = await tx.invoice.update({
        where: { id: invoiceId },
        data: { status: "VOID" },
        include: this.listInclude(),
      });

      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "invoice.voided",
          entity: "Invoice",
          entityId: invoiceId,
          previousJson: {
            invoiceNumber: invoice.invoiceNumber,
            status: invoice.status,
            paid: Number(invoice.paid),
            total: Number(invoice.total),
          },
          newJson: {
            invoiceNumber: invoice.invoiceNumber,
            status: "VOID",
          },
        },
        tx,
      );
      return updated;
    });
  }
}
