import { Type } from "class-transformer";
import { attendanceStatuses, type AttendanceStatus } from "@wfh/contracts";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from "class-validator";

export class RecordCheckpointDto {
  @IsUUID()
  fileId!: string;
}

export const attendanceDatePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class DateRangePageDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4_294_967_295)
  @IsOptional()
  page?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4_294_967_295)
  @IsOptional()
  pageSize?: number;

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
}

export class AdminListAttendanceDto extends ListAttendanceDto {
  @IsUUID()
  @IsOptional()
  employeeId?: string;
}
