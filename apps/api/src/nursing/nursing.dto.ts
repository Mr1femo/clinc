import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { NursingSubstate, OrderPriority, OrderStatus } from "@prisma/client";

export class CompleteNursingDto {
  @IsString()
  orderItemId: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  medicationGiven?: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @IsOptional()
  @IsDateString()
  startedAt?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class NursingActionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class VitalsDto {
  @IsString()
  encounterId: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  systolic?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  diastolic?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  heartRate?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  respiratoryRate?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  temperature?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  spo2?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  glucose?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  weightKg?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  heightCm?: number;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @IsOptional()
  @IsString()
  clinicalOrderId?: string;
}

export class ListNursingQueueQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsEnum(NursingSubstate)
  substate?: NursingSubstate;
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
