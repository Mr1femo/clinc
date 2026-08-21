import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { NursingService } from "./nursing.service";
import { CompleteNursingDto, ListNursingQueueQueryDto, NursingActionDto, VitalsDto } from "./nursing.dto";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("nursing")
export class NursingController {
  constructor(private readonly nursing: NursingService) {}

  @Get("catalog")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE, PERMISSIONS.NURSING_QUEUE)
  catalog(@CurrentUser() user: AuthUser) {
    return this.nursing.catalog(user.organizationId!);
  }

  @Get("queue")
  @RequirePermissions(PERMISSIONS.NURSING_QUEUE)
  queue(@CurrentUser() user: AuthUser, @Query() query: ListNursingQueueQueryDto) {
    return this.nursing.queue(user, query);
  }

  @Get("orders/:id")
  @RequirePermissions(PERMISSIONS.NURSING_QUEUE, PERMISSIONS.NURSING_PROCESS)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.nursing.get(user, id);
  }

  @Post("orders/:id/accept")
  @RequirePermissions(PERMISSIONS.NURSING_PROCESS)
  accept(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: NursingActionDto = {}) {
    return this.nursing.accept(user, id, dto ?? {});
  }

  @Post("orders/:id/start")
  @RequirePermissions(PERMISSIONS.NURSING_PROCESS)
  start(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: NursingActionDto = {}) {
    return this.nursing.start(user, id, dto ?? {});
  }

  @Post("orders/:id/complete")
  @RequirePermissions(PERMISSIONS.NURSING_PROCESS)
  complete(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CompleteNursingDto) {
    return this.nursing.complete(user, id, dto);
  }

  @Post("vitals")
  @RequirePermissions(PERMISSIONS.VITALS_WRITE)
  vitals(@CurrentUser() user: AuthUser, @Body() dto: VitalsDto) {
    return this.nursing.recordVitals(user, dto);
  }
}
