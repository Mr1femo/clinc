import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { OrderPriority, OrderStatus, RadiologySubstate } from "@prisma/client";

export class CompleteRadiologyDto {
  @IsString()
  orderItemId: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class RadiologyActionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class ListRadiologyQueueQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsEnum(RadiologySubstate)
  substate?: RadiologySubstate;
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
  @IsOptional()
  @IsEnum(OrderPriority)
  priority?: OrderPriority;
  @IsOptional()
  @IsString()
  doctorId?: string;
  @IsOptional()
  @IsString()
  departmentId?: string;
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
