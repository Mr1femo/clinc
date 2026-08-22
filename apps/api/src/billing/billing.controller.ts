import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { BillingService, CreateInvoiceDto, ListInvoicesQueryDto, PaymentDto } from "./billing.service";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("price-list")
  @RequirePermissions(PERMISSIONS.BILLING_READ)
  priceList(@CurrentUser() user: AuthUser) {
    return this.billing.priceList(user.organizationId!);
  }

  @Get("invoices")
  @RequirePermissions(PERMISSIONS.BILLING_READ)
  list(@CurrentUser() user: AuthUser, @Query() query: ListInvoicesQueryDto) {
    return this.billing.list(user.organizationId!, query);
  }

  @Post("invoices")
  @RequirePermissions(PERMISSIONS.BILLING_MANAGE)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateInvoiceDto) {
    return this.billing.create(user, dto);
  }

  @Post("invoices/:id/payments")
  @RequirePermissions(PERMISSIONS.PAYMENT_MANAGE)
  pay(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: PaymentDto) {
    return this.billing.pay(user, id, dto);
  }

  @Post("invoices/:id/void")
  @RequirePermissions(PERMISSIONS.BILLING_MANAGE)
  voidInvoice(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.billing.voidInvoice(user, id);
  }
}
