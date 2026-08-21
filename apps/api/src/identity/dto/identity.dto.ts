import { IsBoolean, IsEmail, IsOptional, IsString, MinLength } from "class-validator";

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;
}

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;

  @IsString()
  fullNameAr: string;

  @IsString()
  fullNameEn: string;

  @IsString()
  roleKey: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  homeClinicId?: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullNameAr?: string;
  @IsOptional()
  @IsString()
  fullNameEn?: string;
  @IsOptional()
  @IsString()
  phone?: string;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
  @IsOptional()
  @IsString()
  homeClinicId?: string;
  @IsOptional()
  departmentIds?: string[];
  @IsOptional()
  @IsString()
  roleKey?: string;
}
