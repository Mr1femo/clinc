import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  OrderPriority,
  OrderStatus,
  ReferralDestinationKind,
  ReferralSubstate,
} from "@prisma/client";

export class ReferralActionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class ReferralRejectDto extends ReferralActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ListReferralQueueQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsIn(["all", "sent", "received"])
  view?: "all" | "sent" | "received";
  @IsOptional()
  @IsEnum(ReferralSubstate)
  substate?: ReferralSubstate;
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
  @IsOptional()
  @IsEnum(OrderPriority)
  priority?: OrderPriority;
  @IsOptional()
  @IsString()
  referringDoctorId?: string;
  @IsOptional()
  @IsString()
  targetDoctorId?: string;
  @IsOptional()
  @IsString()
  targetDepartmentId?: string;
  @IsOptional()
  @IsEnum(ReferralDestinationKind)
  destinationKind?: ReferralDestinationKind;
  @IsOptional()
  @IsDateString()
  dateFrom?: string;
  @IsOptional()
  @IsDateString()
  dateTo?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
