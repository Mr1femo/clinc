import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { RadiologyService } from "./radiology.service";
import { CompleteRadiologyDto, ListRadiologyQueueQueryDto, RadiologyActionDto } from "./radiology.dto";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("radiology")
export class RadiologyController {
  constructor(private readonly radiology: RadiologyService) {}

  @Get("catalog")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE, PERMISSIONS.RADIOLOGY_QUEUE)
  catalog(@CurrentUser() user: AuthUser) {
    return this.radiology.catalog(user.organizationId!);
  }

  @Get("queue")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_QUEUE)
  queue(@CurrentUser() user: AuthUser, @Query() query: ListRadiologyQueueQueryDto) {
    return this.radiology.queue(user, query);
  }

  @Get("orders/:id")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_QUEUE, PERMISSIONS.RADIOLOGY_PROCESS)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.radiology.get(user, id);
  }

  @Post("orders/:id/accept")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_PROCESS)
  accept(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RadiologyActionDto = {}) {
    return this.radiology.accept(user, id, dto ?? {});
  }

  @Post("orders/:id/start")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_PROCESS)
  start(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RadiologyActionDto = {}) {
    return this.radiology.start(user, id, dto ?? {});
  }

  @Post("orders/:id/complete")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_PROCESS)
  complete(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CompleteRadiologyDto) {
    return this.radiology.complete(user, id, dto);
  }
}
