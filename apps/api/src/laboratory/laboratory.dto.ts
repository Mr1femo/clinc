import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { LabSubstate, OrderPriority, OrderStatus, ResultFlag } from "@prisma/client";

export class ResultItemDto {
  @IsOptional()
  @IsString()
  labTestId?: string;
  @IsOptional()
  @IsString()
  orderItemId?: string;
  @IsString()
  @MaxLength(200)
  name: string;
  @IsString()
  @MaxLength(200)
  value: string;
  @IsOptional()
  @IsString()
  @MaxLength(40)
  unit?: string;
  @IsOptional()
  @IsEnum(ResultFlag)
  flag?: ResultFlag;
}

export class EnterResultDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  interpretation?: string;
  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ResultItemDto)
  items: ResultItemDto[];
}

export class CollectSampleDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  specimenType?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  barcode?: string;
  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
}

export class LabActionDto {
  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
}

export class ListLabQueueQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsEnum(LabSubstate)
  substate?: LabSubstate;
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
