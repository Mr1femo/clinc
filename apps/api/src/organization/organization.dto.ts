import { IsBoolean, IsEnum, IsOptional, IsString } from "class-validator";
import { DepartmentType } from "@prisma/client";

export class CreateDepartmentDto {
  @IsEnum(DepartmentType)
  type: DepartmentType;

  @IsString()
  code: string;

  @IsString()
  nameAr: string;

  @IsString()
  nameEn: string;
}

export class UpdateDepartmentDto {
  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  nameEn?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
