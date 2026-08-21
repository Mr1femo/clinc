import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import {
  AllergySeverity,
  ClinicalRecordStatus,
  ConditionSource,
  ConditionStatus,
  ContactType,
  DocumentCategory,
  Gender,
  MaritalStatus,
  MedicalHistoryCategory,
  PatientStatus,
  PreviousDoctorKind,
} from "@prisma/client";

const PHONE = /^[0-9+\s-]{8,20}$/;

export class EmergencyContactDto {
  @IsString()
  @MaxLength(120)
  name: string;
  @IsString()
  @MaxLength(80)
  relationship: string;
  @IsString()
  @Matches(PHONE)
  phone: string;
  @IsOptional()
  @IsEnum(ContactType)
  contactType?: ContactType;
}

export class ReportedConditionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameAr: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameEn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class PreviousDoctorDto {
  @IsEnum(PreviousDoctorKind)
  kind: PreviousDoctorKind;
  @IsOptional()
  @ValidateIf((o: PreviousDoctorDto) => o.kind === PreviousDoctorKind.INTERNAL)
  @IsString()
  internalDoctorId?: string;
  @IsOptional()
  @ValidateIf((o: PreviousDoctorDto) => o.kind === PreviousDoctorKind.EXTERNAL)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialty?: string;
  @IsOptional()
  @IsString()
  @MaxLength(160)
  clinicName?: string;
  @IsOptional()
  @IsDateString()
  lastVisitOn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreatePatientDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameAr: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameEn?: string;
  @IsDateString()
  dateOfBirth: string;
  @IsEnum(Gender)
  gender: Gender;
  @IsString()
  @Matches(PHONE)
  phone: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @Matches(PHONE)
  secondaryPhone?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsEmail()
  @MaxLength(160)
  email?: string;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  nationalId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  addressAr?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  addressEn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nationality?: string;
  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodType?: string;
  @IsOptional()
  @IsEnum(MaritalStatus)
  maritalStatus?: MaritalStatus;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  occupation?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => EmergencyContactDto)
  emergencyContacts?: EmergencyContactDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ReportedConditionDto)
  reportedConditions?: ReportedConditionDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PreviousDoctorDto)
  previousDoctors?: PreviousDoctorDto[];
  @IsOptional()
  @IsBoolean()
  forceCreate?: boolean;
}

export class UpdatePatientDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameAr?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameEn?: string;
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;
  @IsOptional()
  @IsString()
  @Matches(PHONE)
  phone?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @Matches(PHONE)
  secondaryPhone?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsEmail()
  @MaxLength(160)
  email?: string;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  nationalId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  addressAr?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  addressEn?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nationality?: string;
  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodType?: string;
  @IsOptional()
  @IsEnum(MaritalStatus)
  maritalStatus?: MaritalStatus;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  occupation?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => EmergencyContactDto)
  emergencyContacts?: EmergencyContactDto[];
  @IsOptional()
  @IsBoolean()
  forceCreate?: boolean;
}

export class DuplicateCheckDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameAr: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullNameEn?: string;
  @IsDateString()
  dateOfBirth: string;
  @IsString()
  @Matches(PHONE)
  phone: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== "" && v != null)
  @IsEmail()
  email?: string;
}

export class AllergyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  substance: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reaction?: string;
  @IsOptional()
  @IsEnum(AllergySeverity)
  severity?: AllergySeverity;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
  @IsOptional()
  @IsEnum(ClinicalRecordStatus)
  status?: ClinicalRecordStatus;
}

export class ConditionDto extends ReportedConditionDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  icd10?: string;
  @IsOptional()
  @IsDateString()
  diagnosedAt?: string;
  @IsOptional()
  @IsEnum(ConditionStatus)
  status?: ConditionStatus;
  @IsOptional()
  @IsEnum(ConditionSource)
  source?: ConditionSource;
}

export class HistoryDto {
  @IsEnum(MedicalHistoryCategory)
  category: MedicalHistoryCategory;
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  titleAr: string;
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  titleEn: string;
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
  @IsOptional()
  @IsDateString()
  occurredOn?: string;
}

export class MedicationDto {
  @IsString()
  @MaxLength(160)
  name: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  dosage?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  frequency?: string;
}

export class ListPatientsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
  @IsOptional()
  @IsEnum(PatientStatus)
  status?: PatientStatus;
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
  @IsOptional()
  @IsString()
  sort?: "createdAt" | "fullNameEn" | "mrn" | "dateOfBirth";
  @IsOptional()
  @IsString()
  order?: "asc" | "desc";
}

/** Optional pagination for chart sub-resources and timeline. */
export class PatientChartPageQueryDto {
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
  @IsOptional()
  @IsString()
  encounterId?: string;
}

export { DocumentCategory };
