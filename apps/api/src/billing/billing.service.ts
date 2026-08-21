import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { NumberingService } from "../common/numbering/numbering.service";
import { AuthUser } from "../common/auth/auth-user";
import { AuditService } from "../common/outbox/audit.service";
import { IsArray, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { PaymentMethod } from "@prisma/client";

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
}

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

  /**
   * Invoice list — backward compatible:
   * - No page/pageSize → array (take 100), legacy billing UI contract
   * - With page/pageSize → { items, total, page, pageSize }
   */
  async list(orgId: string, query: ListInvoicesQueryDto = {}) {
    const where = { organizationId: orgId };
    const include = {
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
    const total = dto.items.reduce((s, i) => s + i.unitPrice * (i.quantity ?? 1), 0);
    const invoice = await this.prisma.$transaction(async (tx) => {
      const invoiceNumber = await this.numbering.next(user.organizationId!, "INV", "INV", tx);
      const created = await tx.invoice.create({
        data: {
          organizationId: user.organizationId!,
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
        include: { items: true, patient: true },
      });
      await this.audit.log(
        {
          organizationId: user.organizationId!,
          userId: user.id,
          action: "invoice.created",
          entity: "Invoice",
          entityId: created.id,
          newJson: { invoiceNumber, total },
        },
        tx,
      );
      return created;
    });
    return invoice;
  }

  async pay(user: AuthUser, invoiceId: string, dto: PaymentDto) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: user.organizationId! },
    });
    if (!invoice) throw new NotFoundException();
    if (invoice.status === "VOID" || invoice.status === "PAID") {
      throw new BadRequestException("Invoice cannot accept payment");
    }
    const paid = Number(invoice.paid) + dto.amount;
    if (paid > Number(invoice.total) + 0.001) throw new BadRequestException("Payment exceeds balance");
    const status = paid >= Number(invoice.total) ? "PAID" : "PARTIALLY_PAID";
    const updated = await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        paid,
        status,
        payments: {
          create: { amount: dto.amount, method: dto.method, receivedById: user.id, notes: dto.notes },
        },
      },
      include: { payments: true, items: true, patient: true },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "payment.recorded",
      entity: "Invoice",
      entityId: invoiceId,
      newJson: dto as object,
    });
    return updated;
  }
}
