import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { LaboratoryService } from "./laboratory.service";
import {
  CollectSampleDto,
  EnterResultDto,
  LabActionDto,
  ListLabQueueQueryDto,
} from "./laboratory.dto";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";

@Controller("laboratory")
export class LaboratoryController {
  constructor(private readonly lab: LaboratoryService) {}

  @Get("catalog")
  @RequirePermissions(PERMISSIONS.ORDER_CREATE, PERMISSIONS.LAB_QUEUE)
  catalog(@CurrentUser() user: AuthUser) {
    return this.lab.catalog(user.organizationId!);
  }

  @Get("queue")
  @RequirePermissions(PERMISSIONS.LAB_QUEUE)
  queue(@CurrentUser() user: AuthUser, @Query() query: ListLabQueueQueryDto) {
    return this.lab.queue(user, query);
  }

  @Get("orders/:id")
  @RequirePermissions(PERMISSIONS.LAB_QUEUE, PERMISSIONS.LAB_PROCESS, PERMISSIONS.LAB_VERIFY)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.lab.get(user, id);
  }

  @Post("orders/:id/accept")
  @RequirePermissions(PERMISSIONS.LAB_PROCESS)
  accept(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: LabActionDto) {
    return this.lab.accept(user, id, dto);
  }

  @Post("orders/:id/sample")
  @RequirePermissions(PERMISSIONS.LAB_PROCESS)
  sample(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CollectSampleDto) {
    return this.lab.collectSample(user, id, dto);
  }

  @Post("orders/:id/process")
  @RequirePermissions(PERMISSIONS.LAB_PROCESS)
  process(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: LabActionDto) {
    return this.lab.startProcessing(user, id, dto);
  }

  @Post("orders/:id/results")
  @RequirePermissions(PERMISSIONS.LAB_PROCESS)
  results(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: EnterResultDto) {
    return this.lab.enterResult(user, id, dto);
  }

  @Post("orders/:id/verify")
  @RequirePermissions(PERMISSIONS.LAB_VERIFY)
  verify(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: LabActionDto) {
    return this.lab.verify(user, id, dto);
  }
}
