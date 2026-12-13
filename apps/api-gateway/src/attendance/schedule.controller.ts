import { Body, Controller, Get, Header, Put, Query, Req } from "@nestjs/common";
import { workScheduleTimePattern } from "@wfh/contracts";
import { IsDateString, IsOptional, Matches } from "class-validator";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { AttendanceClient } from "./attendance-client";
import { attendanceDatePattern } from "./attendance.dto";

class GetScheduleDto {
  @IsOptional()
  @Matches(attendanceDatePattern)
  @IsDateString({ strict: true })
  date?: string;
}

class SetScheduleDto {
  @Matches(workScheduleTimePattern)
  startTime!: string;

  @Matches(workScheduleTimePattern)
  endTime!: string;

  @Matches(attendanceDatePattern)
  @IsDateString({ strict: true })
  effectiveFrom!: string;
}

@Controller("work-schedule")
export class ScheduleController {
  constructor(private readonly attendance: AttendanceClient) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @Permissions("schedule.read")
  get(@Query() query: GetScheduleDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.getSchedule(query, request);
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @Permissions("schedule.write")
  set(@Body() body: SetScheduleDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.setSchedule(body, request);
  }
}
