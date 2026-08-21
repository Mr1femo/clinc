import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ClinicalOrdersService } from "./clinical-orders.service";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import {
  CancelOrderDto,
  CreateClinicalOrderDto,
  ListClinicalOrdersQueryDto,
  TransitionOrderDto,
} from "./clinical-orders.dto";

@Controller("clinical-orders")
export class ClinicalOrdersController {
  constructor(private readonly orders: ClinicalOrdersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ORDER_READ, PERMISSIONS.ORDER_REVIEW)
  list(@CurrentUser() user: AuthUser, @Query() query: ListClinicalOrdersQueryDto) {
    return this.orders.list(user, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ORDER_CREATE)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateClinicalOrderDto) {
    return this.orders.create(user, dto);
  }

  @Get("mine/pending")
  @RequirePermissions(PERMISSIONS.ORDER_READ, PERMISSIONS.ORDER_REVIEW)
  mine(@CurrentUser() user: AuthUser, @Query() query: ListClinicalOrdersQueryDto) {
    return this.orders.pendingForDoctor(user, query);
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.ORDER_READ)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.orders.get(user, id);
  }

  @Post(":id/cancel")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE, PERMISSIONS.USER_MANAGE)
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CancelOrderDto) {
    return this.orders.cancel(user, id, dto?.reason, dto?.expectedVersion);
  }

  @Post(":id/transition")
  @RequirePermissions(
    PERMISSIONS.ORDER_CREATE,
    PERMISSIONS.LAB_PROCESS,
    PERMISSIONS.PHARMACY_DISPENSE,
    PERMISSIONS.NURSING_PROCESS,
    PERMISSIONS.RADIOLOGY_PROCESS,
    PERMISSIONS.REFERRAL_PROCESS,
  )
  transition(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: TransitionOrderDto,
  ) {
    return this.orders.transition(user, id, dto.toStatus, dto.reason, dto.expectedVersion);
  }
}
