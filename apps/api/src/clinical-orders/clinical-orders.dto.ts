import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { OrderPriority, OrderStatus, OrderType } from "@prisma/client";

export class OrderItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  catalogCode?: string;
  @IsString()
  @MaxLength(200)
  nameAr: string;
  @IsString()
  @MaxLength(200)
  nameEn: string;
  @IsOptional()
  @IsNumber()
  quantity?: number;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  instructions?: string;
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
  @IsOptional()
  @IsString()
  labTestId?: string;
  @IsOptional()
  @IsString()
  medicationId?: string;
  @IsOptional()
  @IsString()
  procedureId?: string;
  @IsOptional()
  @IsString()
  radiologyStudyId?: string;
}

export class CreateClinicalOrderDto {
  @IsString()
  encounterId: string;
  @IsOptional()
  @IsString()
  patientId?: string;
  @IsEnum(OrderType)
  orderType: OrderType;
  @IsOptional()
  @IsEnum(OrderPriority)
  priority?: OrderPriority;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];
}

export class TransitionOrderDto {
  @IsEnum(OrderStatus)
  toStatus: OrderStatus;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
}

export class CancelOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
}

export class ListClinicalOrdersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsString()
  patientId?: string;
  @IsOptional()
  @IsString()
  encounterId?: string;
  @IsOptional()
  @IsString()
  doctorId?: string;
  @IsOptional()
  @IsEnum(OrderType)
  orderType?: OrderType;
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
  @IsOptional()
  @IsEnum(OrderPriority)
  priority?: OrderPriority;
  @IsOptional()
  @IsDateString()
  dateFrom?: string;
  @IsOptional()
  @IsDateString()
  dateTo?: string;
  @IsOptional()
  @IsString()
  departmentId?: string;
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
