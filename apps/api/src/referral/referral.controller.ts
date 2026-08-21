import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ReferralService } from "./referral.service";
import { ListReferralQueueQueryDto, ReferralActionDto, ReferralRejectDto } from "./referral.dto";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("referral")
export class ReferralController {
  constructor(private readonly referral: ReferralService) {}

  @Get("queue")
  @RequirePermissions(PERMISSIONS.REFERRAL_QUEUE)
  queue(@CurrentUser() user: AuthUser, @Query() query: ListReferralQueueQueryDto) {
    return this.referral.queue(user, query);
  }

  @Get("orders/:id")
  @RequirePermissions(PERMISSIONS.REFERRAL_QUEUE)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.referral.get(user, id);
  }

  @Post("orders/:id/accept")
  @RequirePermissions(PERMISSIONS.REFERRAL_PROCESS)
  accept(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReferralActionDto = {}) {
    return this.referral.accept(user, id, dto ?? {});
  }

  @Post("orders/:id/start")
  @RequirePermissions(PERMISSIONS.REFERRAL_PROCESS)
  start(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReferralActionDto = {}) {
    return this.referral.start(user, id, dto ?? {});
  }

  @Post("orders/:id/complete")
  @RequirePermissions(PERMISSIONS.REFERRAL_PROCESS)
  complete(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReferralActionDto = {}) {
    return this.referral.complete(user, id, dto ?? {});
  }

  @Post("orders/:id/reject")
  @RequirePermissions(PERMISSIONS.REFERRAL_QUEUE, PERMISSIONS.REFERRAL_PROCESS, PERMISSIONS.ORDER_CREATE)
  reject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReferralRejectDto = {}) {
    return this.referral.reject(user, id, dto ?? {});
  }

  @Post("orders/:id/cancel")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE)
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReferralRejectDto = {}) {
    return this.referral.cancel(user, id, dto ?? {});
  }
}
