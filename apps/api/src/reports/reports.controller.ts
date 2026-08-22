import { Controller, Get } from "@nestjs/common";
import { ReportsService } from "./reports.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";

@Controller("reports")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("doctor")
  @RequirePermissions(PERMISSIONS.REPORT_OWN, PERMISSIONS.ORDER_REVIEW)
  doctor(@CurrentUser() user: AuthUser) {
    return this.reports.doctor(user);
  }

  @Get("laboratory")
  @RequirePermissions(PERMISSIONS.LAB_QUEUE, PERMISSIONS.REPORT_DEPT)
  lab(@CurrentUser() user: AuthUser) {
    return this.reports.lab(user);
  }

  @Get("pharmacy")
  @RequirePermissions(PERMISSIONS.PHARMACY_QUEUE, PERMISSIONS.REPORT_DEPT)
  pharmacy(@CurrentUser() user: AuthUser) {
    return this.reports.pharmacy(user);
  }

  @Get("nursing")
  @RequirePermissions(PERMISSIONS.NURSING_QUEUE, PERMISSIONS.REPORT_DEPT)
  nursing(@CurrentUser() user: AuthUser) {
    return this.reports.nursing(user);
  }

  @Get("admin")
  @RequirePermissions(PERMISSIONS.REPORT_ORG)
  admin(@CurrentUser() user: AuthUser) {
    return this.reports.admin(user);
  }

  @Get("reception")
  @RequirePermissions(PERMISSIONS.REPORT_FRONTDESK, PERMISSIONS.APPOINTMENT_READ)
  reception(@CurrentUser() user: AuthUser) {
    return this.reports.reception(user);
  }

  @Get("financial")
  @RequirePermissions(PERMISSIONS.REPORT_FINANCIAL)
  financial(@CurrentUser() user: AuthUser) {
    return this.reports.financial(user);
  }

  /** Operational specialty home (queue KPIs). Aggregate range reports stay at GET /reports/radiology. */
  @Get("ops/radiology")
  @RequirePermissions(PERMISSIONS.RADIOLOGY_QUEUE, PERMISSIONS.REPORT_DEPT)
  radiologyOps(@CurrentUser() user: AuthUser) {
    return this.reports.radiology(user);
  }

  /** Operational specialty home (queue KPIs). Aggregate range reports stay at GET /reports/referrals. */
  @Get("ops/referrals")
  @RequirePermissions(PERMISSIONS.REFERRAL_QUEUE, PERMISSIONS.REPORT_DEPT)
  referralOps(@CurrentUser() user: AuthUser) {
    return this.reports.referrals(user);
  }
}
