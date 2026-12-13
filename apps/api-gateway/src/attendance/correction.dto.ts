import {
  correctionStatuses,
  correctionTextMaxBytes,
  maxListSearchLength,
  utcTimestampPattern,
  type CorrectionStatus,
} from "@wfh/contracts";
import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { attendanceDatePattern, DateRangePageDto } from "./attendance.dto";

export class SubmitCorrectionDto {
  @Matches(attendanceDatePattern)
  @IsDateString({ strict: true })
  attendanceDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(correctionTextMaxBytes)
  reason!: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Matches(utcTimestampPattern)
  requestedCheckInAt?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Matches(utcTimestampPattern)
  requestedCheckOutAt?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsUUID()
  evidenceFileId?: string;
}

export class ApproveCorrectionDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(correctionTextMaxBytes)
  reason?: string;
}

export class RejectCorrectionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(correctionTextMaxBytes)
  reason!: string;
}

export class ListCorrectionsDto extends DateRangePageDto {
  @IsIn(correctionStatuses)
  @IsOptional()
  status?: CorrectionStatus;
}

export class AdminListCorrectionsDto extends ListCorrectionsDto {
  @IsUUID()
  @IsOptional()
  employeeId?: string;

  @IsString()
  @MaxLength(maxListSearchLength)
  @IsOptional()
  search?: string;
}
