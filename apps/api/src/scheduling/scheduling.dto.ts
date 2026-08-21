import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { AppointmentStatus } from "@prisma/client";

export class CreateAppointmentDto {
  @IsString()
  patientId: string;
  @IsString()
  doctorId: string;
  @IsOptional()
  @IsString()
  departmentId?: string;
  @IsDateString()
  startsAt: string;
  @IsOptional()
  @IsDateString()
  endsAt?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

export class RescheduleAppointmentDto {
  @IsOptional()
  @IsDateString()
  startsAt?: string;
  @IsOptional()
  @IsDateString()
  endsAt?: string;
  @IsOptional()
  @IsString()
  doctorId?: string;
  @IsOptional()
  @IsString()
  departmentId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

export class ListAppointmentsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsString()
  date?: string;
  @IsOptional()
  @IsDateString()
  dateFrom?: string;
  @IsOptional()
  @IsDateString()
  dateTo?: string;
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
  @IsOptional()
  @IsString()
  patientId?: string;
  @IsOptional()
  @IsString()
  doctorId?: string;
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

export class QueueQueryDto {
  @IsOptional()
  @IsString()
  date?: string;
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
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
