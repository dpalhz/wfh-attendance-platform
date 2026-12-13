import { randomUUID } from "node:crypto";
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
import {
  correctionStatuses,
  requestIdPattern,
  uuidPattern,
} from "@wfh/contracts";
import type { Correction__Output } from "@wfh/contracts/generated/attendance/v1/Correction";
import type { CorrectionAction } from "@wfh/contracts/generated/attendance/v1/CorrectionAction";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { rpcPagination } from "../pagination.dto";
import { getRequestId } from "../request-logging";
import { StorageClient } from "../storage/storage-client";
import { AttendanceClient } from "./attendance-client";
import {
  AdminListCorrectionsDto,
  ApproveCorrectionDto,
  ListCorrectionsDto,
  RejectCorrectionDto,
  SubmitCorrectionDto,
} from "./correction.dto";

function correctionResponse(row: Correction__Output) {
  const status = correctionStatuses.find(
    (value) => row.status === `CORRECTION_STATUS_${value}`,
  );
  if (
    !row.correctionId ||
    !row.employeeId ||
    !row.request?.attendanceDate ||
    !row.createdAt ||
    !status
  ) {
    throw new BadGatewayException();
  }
  return {
    correctionId: row.correctionId,
    employeeId: row.employeeId,
    attendanceDate: row.request.attendanceDate,
    reason: row.request.reason,
    requestedCheckInAt: row.request.requestedCheckInAt ?? null,
    requestedCheckOutAt: row.request.requestedCheckOutAt ?? null,
    evidenceFileId: row.request.evidenceFileId ?? null,
    status,
    createdAt: row.createdAt,
    reviewedAt: row.reviewedAt ?? null,
    reviewedBy: row.reviewedBy ?? null,
    rejectionReason: row.rejectionReason ?? null,
  };
}

@Controller("corrections")
export class CorrectionController {
  constructor(
    private readonly attendance: AttendanceClient,
    private readonly storage: StorageClient,
  ) {}

  @Post()
  @Header("Cache-Control", "no-store")
  @Permissions("correction.create")
  async submit(
    @Body() body: SubmitCorrectionDto,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const id = key === undefined ? randomUUID() : key;
    if (typeof id !== "string" || !uuidPattern.test(id))
      throw new BadRequestException();
    const operationId = id.toLowerCase();
    response.setHeader("Idempotency-Key", operationId);
    return correctionResponse(
      await this.attendance.submitCorrection({ ...body, operationId }, request),
    );
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  @Permissions("correction.read.self")
  me(@Query() query: ListCorrectionsDto, @Req() request: AuthenticatedRequest) {
    return this.list(query, request);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  @Permissions("correction.read.all")
  all(
    @Query() query: AdminListCorrectionsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.list(query, request, query);
  }

  @Post(":id/approve")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("correction.approve")
  approve(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ApproveCorrectionDto,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.review(
      id,
      "CORRECTION_ACTION_APPROVE",
      body?.reason,
      key,
      request,
      response,
    );
  }

  @Post(":id/reject")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("correction.reject")
  reject(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: RejectCorrectionDto,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.review(
      id,
      "CORRECTION_ACTION_REJECT",
      body.reason,
      key,
      request,
      response,
    );
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("correction.cancel")
  cancel(
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("idempotency-key") key: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.review(
      id,
      "CORRECTION_ACTION_CANCEL",
      undefined,
      key,
      request,
      response,
    );
  }

  @Get(":id/evidence")
  @Header("Cache-Control", "no-store")
  @Permissions("files.read")
  evidence(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.storage.presignCorrectionEvidence(id, request);
  }

  private async list(
    query: ListCorrectionsDto,
    request: AuthenticatedRequest,
    filters?: Pick<AdminListCorrectionsDto, "employeeId" | "search">,
  ) {
    const result = await this.attendance.listCorrections(
      {
        pagination: rpcPagination(query),
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        status: query.status ? `CORRECTION_STATUS_${query.status}` : undefined,
        employeeId: filters?.employeeId,
        employeeSearch: filters?.search,
      },
      request,
    );
    if (!result.pageInfo) throw new BadGatewayException();
    return {
      data: result.corrections.map(correctionResponse),
      meta: result.pageInfo,
    };
  }

  private async review(
    id: string,
    action: CorrectionAction,
    reason: string | undefined,
    key: unknown,
    request: AuthenticatedRequest,
    response: Response,
  ) {
    const idempotencyKey = key === undefined ? getRequestId(request) : key;
    if (
      typeof idempotencyKey !== "string" ||
      !requestIdPattern.test(idempotencyKey)
    )
      throw new BadRequestException();
    response.setHeader("Idempotency-Key", idempotencyKey);
    return correctionResponse(
      await this.attendance.reviewCorrection(
        {
          correctionId: id,
          action,
          reason,
          idempotencyKey,
        },
        request,
      ),
    );
  }
}
