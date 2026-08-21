import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { SchedulingService } from "./scheduling.service";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import {
  CreateAppointmentDto,
  ListAppointmentsQueryDto,
  QueueQueryDto,
  RescheduleAppointmentDto,
} from "./scheduling.dto";

@Controller()
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get("appointments")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_READ)
  list(@CurrentUser() user: AuthUser, @Query() query: ListAppointmentsQueryDto) {
    return this.scheduling.list(user, query);
  }

  @Get("appointments/queue")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_READ)
  queue(@CurrentUser() user: AuthUser, @Query() query: QueueQueryDto) {
    return this.scheduling.queue(user, query);
  }

  @Get("queues/me")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_READ)
  queueAlias(@CurrentUser() user: AuthUser, @Query() query: QueueQueryDto) {
    return this.scheduling.queue(user, query);
  }

  @Get("appointments/:id")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_READ)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.scheduling.get(user, id);
  }

  @Post("appointments")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_MANAGE)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAppointmentDto) {
    return this.scheduling.create(user, dto);
  }

  @Patch("appointments/:id")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_MANAGE)
  reschedule(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RescheduleAppointmentDto) {
    return this.scheduling.reschedule(user, id, dto);
  }

  @Post("appointments/:id/arrive")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_MANAGE)
  arrive(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.scheduling.arrive(user, id);
  }

  @Post("appointments/:id/cancel")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_MANAGE)
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.scheduling.cancel(user, id);
  }

  @Post("appointments/:id/no-show")
  @RequirePermissions(PERMISSIONS.APPOINTMENT_MANAGE)
  noShow(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.scheduling.noShow(user, id);
  }
}
