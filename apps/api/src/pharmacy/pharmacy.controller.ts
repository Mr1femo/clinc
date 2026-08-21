import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { PharmacyService } from "./pharmacy.service";
import { DispenseDto, ListPharmacyQueueQueryDto, PharmacyActionDto, RestockLotDto } from "./pharmacy.dto";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("pharmacy")
export class PharmacyController {
  constructor(private readonly pharmacy: PharmacyService) {}

  @Get("catalog")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE, PERMISSIONS.PHARMACY_QUEUE)
  catalog(@CurrentUser() user: AuthUser) {
    return this.pharmacy.catalog(user.organizationId!);
  }

  @Get("queue")
  @RequirePermissions(PERMISSIONS.PHARMACY_QUEUE)
  queue(@CurrentUser() user: AuthUser, @Query() query: ListPharmacyQueueQueryDto) {
    return this.pharmacy.queue(user, query);
  }

  @Get("inventory")
  @RequirePermissions(PERMISSIONS.PHARMACY_INVENTORY)
  inventory(@CurrentUser() user: AuthUser) {
    return this.pharmacy.inventory(user.organizationId!);
  }

  @Get("orders/:id")
  @RequirePermissions(PERMISSIONS.PHARMACY_QUEUE, PERMISSIONS.PHARMACY_DISPENSE)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.pharmacy.get(user, id);
  }

  @Post("orders/:id/process")
  @RequirePermissions(PERMISSIONS.PHARMACY_DISPENSE)
  process(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: PharmacyActionDto = {}) {
    return this.pharmacy.startProcessing(user, id, dto ?? {});
  }

  @Post("orders/:id/dispense")
  @RequirePermissions(PERMISSIONS.PHARMACY_DISPENSE)
  dispense(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: DispenseDto) {
    return this.pharmacy.dispense(user, id, dto);
  }

  @Post("inventory/lots")
  @RequirePermissions(PERMISSIONS.PHARMACY_INVENTORY)
  restock(@CurrentUser() user: AuthUser, @Body() dto: RestockLotDto) {
    return this.pharmacy.restock(user, dto);
  }
}
