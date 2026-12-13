import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { requestIdPattern } from "@wfh/contracts";
import type { Attendance__Output } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { EmployeeClient } from "../employee/employee-client";
import { rpcPagination } from "../pagination.dto";
import { getRequestId } from "../request-logging";
import { StorageClient } from "../storage/storage-client";
import { AttendanceClient } from "./attendance-client";
import {
  AdminListAttendanceDto,
  AttendancePhotoQueryDto,
  ListAttendanceDto,
  RecordCheckpointDto,
} from "./attendance.dto";

function attendanceResponse(row: Attendance__Output) {
  if (!row.attendanceId || !row.employeeId || !row.attendanceDate) {
    throw new BadGatewayException();
  }
  return {
    attendanceId: row.attendanceId,
    employeeId: row.employeeId,
    attendanceDate: row.attendanceDate,
    checkInAt: row.checkInAt ?? null,
    checkOutAt: row.checkOutAt ?? null,
    checkInFileId: row.checkInFileId ?? null,
    checkOutFileId: row.checkOutFileId ?? null,
    punctuality:
      row.punctuality === "PUNCTUALITY_ON_TIME"
        ? "ON_TIME"
        : row.punctuality === "PUNCTUALITY_LATE"
          ? "LATE"
          : null,
  };
}

@Controller("attendance")
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceClient,
    private readonly employees: EmployeeClient,
    private readonly storage: StorageClient,
  ) {}

  @Post("check-in")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("attendance.checkin")
  checkIn(
    @Body() dto: RecordCheckpointDto,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.record("CHECKPOINT_TYPE_CHECK_IN", dto, key, request, response);
  }

  @Post("check-out")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("attendance.checkout")
  checkOut(
    @Body() dto: RecordCheckpointDto,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.record(
      "CHECKPOINT_TYPE_CHECK_OUT",
      dto,
      key,
      request,
      response,
    );
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  @Permissions("attendance.read.self")
  me(@Query() query: ListAttendanceDto, @Req() request: AuthenticatedRequest) {
    return this.list(query, request);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  @Permissions("attendance.read.all")
  all(
    @Query() query: AdminListAttendanceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.list(query, request, query);
  }

  @Get(":id/photo")
  @Header("Cache-Control", "no-store")
  @Permissions("attendance.read.all")
  photo(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: AttendancePhotoQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.storage.presignAttendancePhoto(
      { attendanceId: id, type: `CHECKPOINT_TYPE_${query.type}` },
      request,
    );
  }

  private async record(
    type: "CHECKPOINT_TYPE_CHECK_IN" | "CHECKPOINT_TYPE_CHECK_OUT",
    dto: RecordCheckpointDto,
    key: unknown,
    request: AuthenticatedRequest,
    response: Response,
  ) {
    const idempotencyKey = key === undefined ? getRequestId(request) : key;
    if (
      typeof idempotencyKey !== "string" ||
      !requestIdPattern.test(idempotencyKey)
    ) {
      throw new BadRequestException();
    }
    response.setHeader("Idempotency-Key", idempotencyKey);
    return attendanceResponse(
      await this.attendance.record(
        { type, fileId: dto.fileId, idempotencyKey },
        request,
      ),
    );
  }

  private async list(
    query: ListAttendanceDto,
    request: AuthenticatedRequest,
    filters?: AdminListAttendanceDto,
  ) {
    const result = await this.attendance.list(
      {
        pagination: rpcPagination(query),
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        status: query.status ? `ATTENDANCE_STATUS_${query.status}` : undefined,
        punctuality: query.punctuality
          ? `PUNCTUALITY_${query.punctuality}`
          : undefined,
        employeeId: filters?.employeeId,
        employeeSearch: filters?.search,
      },
      request,
    );
    if (!result.pageInfo) throw new BadGatewayException();
    const data = result.attendance.map(attendanceResponse);
    if (filters?.includeEmployee === "true" && data.length) {
      const ids = [...new Set(data.map((row) => row.employeeId))];
      const { employees } = await this.employees.identities(ids, request);
      const byId = new Map(
        employees.map((employee) => [employee.employeeId, employee]),
      );
      return {
        data: data.map((row) => ({
          ...row,
          employee: byId.get(row.employeeId) ?? null,
        })),
        meta: result.pageInfo,
      };
    }
    return {
      data,
      meta: result.pageInfo,
    };
  }
}
