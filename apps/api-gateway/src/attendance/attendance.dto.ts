import {
  attendanceStatuses,
  maxListSearchLength,
  punctualities,
  type AttendanceStatus,
  type Punctuality,
} from "@wfh/contracts";
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";
import { PaginationDto } from "../pagination.dto";

export class RecordCheckpointDto {
  @IsUUID()
  fileId!: string;
}

export const attendanceDatePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class DateRangePageDto extends PaginationDto {
  @Matches(attendanceDatePattern)
  @IsDateString({ strict: true })
  @IsOptional()
  dateFrom?: string;

  @Matches(attendanceDatePattern)
  @IsDateString({ strict: true })
  @IsOptional()
  dateTo?: string;
}

export class ListAttendanceDto extends DateRangePageDto {
  @IsIn(attendanceStatuses)
  @IsOptional()
  status?: AttendanceStatus;

  @IsIn(punctualities)
  @IsOptional()
  punctuality?: Punctuality;
}

export class AdminListAttendanceDto extends ListAttendanceDto {
  @IsUUID()
  @IsOptional()
  employeeId?: string;

  @IsString()
  @MaxLength(maxListSearchLength)
  @IsOptional()
  search?: string;

  @IsIn(["true", "false"])
  @IsOptional()
  includeEmployee?: "true" | "false";
}

export class AttendancePhotoQueryDto {
  @IsIn(["CHECK_IN", "CHECK_OUT"])
  type!: "CHECK_IN" | "CHECK_OUT";
}
