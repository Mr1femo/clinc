import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { OrderPriority, OrderStatus, PharmacySubstate } from "@prisma/client";

export class DispenseLineDto {
  @IsString()
  pharmacyOrderItemId: string;
  @IsString()
  lotId: string;
  @IsInt()
  @Min(1)
  quantity: number;
}

export class DispenseDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DispenseLineDto)
  items: DispenseLineDto[];
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class PharmacyActionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedVersion?: number;
}

export class RestockLotDto {
  @IsString()
  medicationId: string;
  @IsString()
  @MaxLength(80)
  batchNumber: string;
  @IsDateString()
  expiryDate: string;
  @IsInt()
  @Min(1)
  quantity: number;
}

export class ListPharmacyQueueQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsEnum(PharmacySubstate)
  substate?: PharmacySubstate;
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
