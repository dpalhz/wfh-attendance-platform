import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { SearchPageDto } from "../pagination.dto";

export class CreateEmployeeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  employeeNumber!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  fullName!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class UpdateEmployeeDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  employeeNumber?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  fullName?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class ListEmployeesDto extends SearchPageDto {
  @IsIn(["ACTIVE", "INACTIVE"])
  @IsOptional()
  status?: "ACTIVE" | "INACTIVE";
}
