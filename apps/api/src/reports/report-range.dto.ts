import { IsIn, IsOptional, Matches } from "class-validator";
import { REPORT_PRESETS } from "./report-range";

export class ReportRangeQueryDto {
  @IsOptional()
  @IsIn([...REPORT_PRESETS])
  preset?: string;

  /** Inclusive start date YYYY-MM-DD (org-local). Required when preset=custom. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  /** Inclusive end date YYYY-MM-DD (org-local). Required when preset=custom. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}
