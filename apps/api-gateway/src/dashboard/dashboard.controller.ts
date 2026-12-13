import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
  Req,
} from "@nestjs/common";
import { calendarInZone, isCalendarDate } from "@wfh/runtime";
import { IsIn, IsOptional, Matches } from "class-validator";
import { AttendanceClient } from "../attendance/attendance-client";
import { attendanceDatePattern } from "../attendance/attendance.dto";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { EmployeeClient } from "../employee/employee-client";
import { dashboardSummary, type DashboardPeriod } from "./dashboard-summary";

class DashboardQueryDto {
  @IsOptional()
  @Matches(/^(?:0?[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @Matches(/^[1-9]\d{3}$/)
  year?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  includeWeekends?: "true" | "false";

  @IsOptional()
  @Matches(attendanceDatePattern)
  date?: string;
}

@Controller("dashboard/admin")
export class DashboardController {
  constructor(
    private readonly employees: EmployeeClient,
    private readonly attendance: AttendanceClient,
  ) {}

  @Get("summary")
  @Header("Cache-Control", "no-store")
  @Permissions("dashboard.read")
  async summary(
    @Query() query: DashboardQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const { timezone, rateWeekdays } = await this.attendance.getSchedule(
      {},
      request,
    );
    if (!timezone || !rateWeekdays.length) throw new BadGatewayException();
    const today = calendarInZone(timezone)(new Date());
    const year = Number(query.year ?? today.slice(0, 4));
    const month = Number(query.month ?? today.slice(5, 7));
    const dateFrom = new Date(Date.UTC(year, month - 1, 1))
      .toISOString()
      .slice(0, 10);
    const dateTo = new Date(Date.UTC(year, month, 0))
      .toISOString()
      .slice(0, 10);
    const throughDate =
      today < dateFrom ? null : today < dateTo ? today : dateTo;
    if (
      query.date &&
      (!throughDate ||
        !isCalendarDate(query.date) ||
        query.date < dateFrom ||
        query.date > throughDate)
    ) {
      throw new BadRequestException(
        "Select a date in the requested period through today.",
      );
    }
    const period: DashboardPeriod = {
      year,
      month,
      dateFrom,
      dateTo,
      throughDate,
      timezone,
      includeWeekends: query.includeWeekends === "true",
    };
    if (!throughDate) {
      return dashboardSummary(period, null, rateWeekdays, [], []);
    }

    const range = { dateFrom, dateTo: throughDate };
    const { windows } = await this.employees.eligibilityWindows(
      { ...range, timezone },
      request,
    );
    const { days } = await this.attendance.dailyCounts(
      { ...range, windows },
      request,
    );
    return dashboardSummary(
      period,
      query.date ?? throughDate,
      rateWeekdays,
      windows,
      days,
    );
  }
}
