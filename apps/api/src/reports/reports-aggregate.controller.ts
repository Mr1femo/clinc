import { Controller, Get, Query } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { ReportsAggregateService } from "./reports-aggregate.service";
import { ReportRangeQueryDto } from "./report-range.dto";

/**
 * Aggregate / management reporting APIs.
 * Operational endpoints in ReportsController remain unchanged for /dashboard queues.
 *
 * Note: GET /reports/laboratory|pharmacy|nursing are reserved for operational queues.
 * Aggregate counterparts live under /reports/metrics/*.
 */
@Controller("reports")
export class ReportsAggregateController {
  constructor(private readonly aggregate: ReportsAggregateService) {}

  @Get("dashboard")
  @RequirePermissions(PERMISSIONS.REPORT_ORG)
  dashboard(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.dashboard(user, query);
  }

  @Get("patients")
  @RequirePermissions(PERMISSIONS.REPORT_ORG)
  patients(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.patients(user, query);
  }

  @Get("appointments")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_FRONTDESK)
  appointments(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.appointments(user, query);
  }

  @Get("encounters")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_OWN)
  encounters(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.encounters(user, query);
  }

  @Get("orders")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_OWN)
  orders(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.orders(user, query);
  }

  @Get("metrics/laboratory")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.LAB_QUEUE)
  laboratory(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.laboratory(user, query);
  }

  @Get("metrics/pharmacy")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.PHARMACY_QUEUE)
  pharmacy(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.pharmacy(user, query);
  }

  @Get("metrics/nursing")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.NURSING_QUEUE)
  nursing(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.nursing(user, query);
  }

  @Get("radiology")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.RADIOLOGY_QUEUE)
  radiology(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.radiology(user, query);
  }

  @Get("referrals")
  @RequirePermissions(PERMISSIONS.REPORT_ORG, PERMISSIONS.REPORT_DEPT, PERMISSIONS.REFERRAL_QUEUE)
  referrals(@CurrentUser() user: AuthUser, @Query() query: ReportRangeQueryDto) {
    return this.aggregate.referrals(user, query);
  }
}
