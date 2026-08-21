import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { ClinicalNoteSection, EncounterStatus } from "@prisma/client";

export class CreateEncounterDto {
  @IsString()
  patientId: string;
  @IsOptional()
  @IsString()
  departmentId?: string;
  @IsOptional()
  @IsString()
  appointmentId?: string;
  @IsOptional()
  @IsBoolean()
  walkIn?: boolean;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  chiefComplaint?: string;
}

export class UpdateEncounterDto {
  @IsString()
  @MaxLength(500)
  chiefComplaint: string;
}

export class NoteDto {
  @IsString()
  @MaxLength(8000)
  body: string;
  @IsOptional()
  @IsEnum(ClinicalNoteSection)
  section?: ClinicalNoteSection;
}

export class UpdateNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  body?: string;
  @IsOptional()
  @IsEnum(ClinicalNoteSection)
  section?: ClinicalNoteSection;
}

export class DiagnosisDto {
  @IsString()
  @MaxLength(200)
  nameAr: string;
  @IsString()
  @MaxLength(200)
  nameEn: string;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  icd10?: string;
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class UpdateDiagnosisDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameAr?: string;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameEn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  icd10?: string;
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class SymptomDto {
  @IsString()
  @MaxLength(200)
  nameAr: string;
  @IsString()
  @MaxLength(200)
  nameEn: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateSymptomDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameAr?: string;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameEn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class PlanDto {
  @IsString()
  @MaxLength(8000)
  body: string;
  @IsOptional()
  @IsDateString()
  followUpOn?: string;
}

export class UpdatePlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  body?: string;
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  followUpOn?: string | null;
}

export class RecordVitalsDto {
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
}

export class ListEncountersQueryDto {
  @IsOptional()
  @IsString()
  patientId?: string;
  @IsOptional()
  @IsString()
  doctorId?: string;
  @IsOptional()
  @IsEnum(EncounterStatus)
  status?: EncounterStatus;
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  walkIn?: boolean;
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
