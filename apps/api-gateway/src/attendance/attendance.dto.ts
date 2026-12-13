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

const datePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class ListAttendanceDto {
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

  @Matches(datePattern)
  @IsDateString({ strict: true })
  @IsOptional()
  dateFrom?: string;

  @Matches(datePattern)
  @IsDateString({ strict: true })
  @IsOptional()
  dateTo?: string;

  @IsIn(attendanceStatuses)
  @IsOptional()
  status?: AttendanceStatus;
}

export class AdminListAttendanceDto extends ListAttendanceDto {
  @IsUUID()
  @IsOptional()
  employeeId?: string;
}
