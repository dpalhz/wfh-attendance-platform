import { randomUUID } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import { Injectable } from "@nestjs/common";
import {
  correctionEvidenceMaxBytes,
  correctionStatuses,
  correctionTextMaxBytes,
  requestIdPattern,
  utcTimestampPattern,
  uuidPattern,
} from "@wfh/contracts";
import type { Correction } from "@wfh/contracts/generated/attendance/v1/Correction";
import type { ListCorrectionsRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListCorrectionsRequest";
import type { ReviewCorrectionRequest__Output } from "@wfh/contracts/generated/attendance/v1/ReviewCorrectionRequest";
import type { SubmitCorrectionRequest__Output } from "@wfh/contracts/generated/attendance/v1/SubmitCorrectionRequest";
import { listPage } from "@wfh/runtime";
import type { PoolConnection } from "mysql2/promise";
import { attendanceConfig } from "../config";
import { AttendanceRepository } from "../infrastructure/attendance.repository";
import {
  CorrectionRepository,
  correctionSortColumns,
  type CorrectionInput,
  type CorrectionRow,
} from "../infrastructure/correction.repository";
import {
  attendanceDay,
  isCalendarDate,
  utcTimestamp,
} from "./attendance-dates";
import { attendanceError } from "./attendance-errors";
import { AttendancePeers } from "./attendance-peers";
import { attendanceSummary } from "./attendance-summary";

const outcomes = {
  CORRECTION_ACTION_APPROVE: "APPROVED",
  CORRECTION_ACTION_REJECT: "REJECTED",
  CORRECTION_ACTION_CANCEL: "CANCELLED",
} as const;

function invalid(message: string) {
  return attendanceError(status.INVALID_ARGUMENT, message);
}

function forbidden() {
  return attendanceError(status.PERMISSION_DENIED, "Permission denied.");
}

function correctionId(input: string): string {
  if (!uuidPattern.test(input)) throw invalid("Invalid correction ID.");
  return input.toLowerCase();
}

function requireCorrection(row: CorrectionRow | null) {
  if (!row) throw attendanceError(status.NOT_FOUND, "Correction not found.");
  return row;
}

function reasonText(value: string | undefined): string | null {
  const reason = value?.trim();
  if (reason && Buffer.byteLength(reason, "utf8") > correctionTextMaxBytes) {
    throw invalid("Provide a valid correction reason.");
  }
  return reason || null;
}

function requestedTime(value: string | undefined, date: string): string | null {
  if (value === undefined) return null;
  if (!utcTimestampPattern.test(value) || !isCalendarDate(value.slice(0, 10))) {
    throw invalid("Expected a valid UTC timestamp.");
  }
  if (attendanceDay(new Date(value)) !== date) {
    throw invalid("Requested time must fall on the attendance date.");
  }
  const [seconds, fraction = ""] = value
    .slice(0, -1)
    .replace("T", " ")
    .split(".");
  return `${seconds}.${fraction.padEnd(6, "0")}`;
}

function response(row: CorrectionRow): Correction {
  return {
    correctionId: row.id,
    employeeId: row.employeeId,
    request: {
      attendanceDate: row.attendanceDate,
      reason: row.reason,
      requestedCheckInAt: utcTimestamp(row.requestedCheckInAt),
      requestedCheckOutAt: utcTimestamp(row.requestedCheckOutAt),
      evidenceFileId: row.evidenceFileId ?? undefined,
    },
    status: `CORRECTION_STATUS_${row.status}`,
    createdAt: utcTimestamp(row.createdAt),
    reviewedAt: utcTimestamp(row.reviewedAt),
    reviewedBy: row.reviewedBy ?? undefined,
    rejectionReason: row.rejectionReason ?? undefined,
  };
}

function replaySubmission(
  row: CorrectionRow,
  employeeId: string,
  input: CorrectionInput,
): Correction {
  if (
    row.employeeId !== employeeId ||
    row.attendanceDate !== input.attendanceDate ||
    row.requestedCheckInAt !== input.requestedCheckInAt ||
    row.requestedCheckOutAt !== input.requestedCheckOutAt ||
    row.reason !== input.reason ||
    row.evidenceFileId !== input.evidenceFileId
  ) {
    throw attendanceError(
      status.ALREADY_EXISTS,
      "Idempotency key is already in use.",
    );
  }
  return response(row);
}

@Injectable()
export class CorrectionService {
  constructor(
    private readonly corrections: CorrectionRepository,
    private readonly attendance: AttendanceRepository,
    private readonly peers: AttendancePeers,
  ) {}

  async submit(
    request: SubmitCorrectionRequest__Output,
    incoming: Metadata,
  ): Promise<Correction> {
    const { actor, metadata } = await this.peers.authenticate(incoming);
    if (actor.role !== "ROLE_EMPLOYEE") throw forbidden();
    const date = request.attendanceDate;
    if (!isCalendarDate(date)) throw invalid("Invalid attendance date.");
    const checkInAt = requestedTime(request.requestedCheckInAt, date);
    const checkOutAt = requestedTime(request.requestedCheckOutAt, date);
    if (
      (!checkInAt && !checkOutAt) ||
      (checkInAt && checkOutAt && checkInAt > checkOutAt)
    ) {
      throw invalid("Provide one or two valid requested times.");
    }
    const reason = reasonText(request.reason);
    if (!reason) throw invalid("Provide a correction reason.");
    const fileId = request.evidenceFileId;
    if (fileId !== undefined && !uuidPattern.test(fileId)) {
      throw invalid("Invalid evidence file ID.");
    }
    const input: CorrectionInput = {
      attendanceDate: date,
      requestedCheckInAt: checkInAt,
      requestedCheckOutAt: checkOutAt,
      reason,
      evidenceFileId: fileId?.toLowerCase() ?? null,
    };
    const id =
      request.operationId === undefined
        ? randomUUID()
        : correctionId(request.operationId);
    const existing = await this.corrections.find(id);
    if (existing) return replaySubmission(existing, actor.employeeId, input);

    const eligibility = await this.peers.eligibility(
      actor.employeeId,
      metadata,
    );
    if (!eligibility.active) throw forbidden();
    if (input.evidenceFileId) {
      const file = await this.peers.evidence(input.evidenceFileId, metadata);
      if (
        file.ownerId !== actor.employeeId ||
        file.fileId !== input.evidenceFileId
      ) {
        throw attendanceError(status.NOT_FOUND, "Evidence file not found.");
      }
      if (
        file.purpose !== "FILE_PURPOSE_CORRECTION_EVIDENCE" ||
        file.sizeBytes < 1 ||
        file.sizeBytes > correctionEvidenceMaxBytes
      ) {
        throw invalid("Invalid correction evidence.");
      }
      if (file.status !== "FILE_STATUS_READY") {
        throw attendanceError(
          status.FAILED_PRECONDITION,
          "Confirm the evidence file before submitting.",
        );
      }
    }
    try {
      return await this.attendance.transaction(async (connection) => {
        await this.corrections.insert(connection, {
          ...input,
          id,
          employeeId: actor.employeeId,
          actorId: actor.userId,
        });
        const result = response(
          requireCorrection(await this.corrections.find(id, connection)),
        );
        await this.attendance.appendAudit(connection, {
          correctionId: id,
          actorId: actor.userId,
          action: "CORRECTION_SUBMITTED",
          before: null,
          after: result,
        });
        return result;
      });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ER_DUP_ENTRY"
      ) {
        const row = await this.corrections.find(id);
        if (row) return replaySubmission(row, actor.employeeId, input);
      }
      throw error;
    }
  }

  async review(
    request: ReviewCorrectionRequest__Output,
    metadata: Metadata,
  ): Promise<Correction> {
    const { actor } = await this.peers.authenticate(metadata);
    if (request.action === "CORRECTION_ACTION_UNSPECIFIED")
      throw invalid("Invalid correction action.");
    const outcome = outcomes[request.action];
    if (!outcome) throw invalid("Invalid correction action.");
    if ((outcome === "CANCELLED") !== (actor.role === "ROLE_EMPLOYEE"))
      throw forbidden();
    const id = correctionId(request.correctionId);
    const key = request.idempotencyKey ?? randomUUID();
    if (!requestIdPattern.test(key)) throw invalid("Invalid idempotency key.");
    const reason = reasonText(request.reason);
    if (outcome === "REJECTED" && !reason)
      throw invalid("Provide a rejection reason.");
    const action = `CORRECTION_${outcome}` as const;

    return this.attendance.transaction(async (connection) => {
      const row = requireCorrection(
        await this.corrections.find(id, connection),
      );
      if (
        actor.role === "ROLE_EMPLOYEE" &&
        row.employeeId !== actor.employeeId
      ) {
        throw attendanceError(status.NOT_FOUND, "Correction not found.");
      }
      if (row.status !== "PENDING") {
        const prior =
          row.status === outcome
            ? await this.corrections.findDecision(connection, id)
            : null;
        if (
          prior &&
          prior.action === action &&
          prior.actorId === actor.userId &&
          prior.requestId === key &&
          prior.reviewReason === reason
        ) {
          return response(row);
        }
        throw attendanceError(
          status.FAILED_PRECONDITION,
          "Only pending corrections can be reviewed or cancelled.",
        );
      }

      const adjustment =
        outcome === "APPROVED"
          ? await this.appendManualCheckpoints(connection, row, actor.userId)
          : undefined;
      await this.corrections.updateDecision(connection, {
        id,
        status: outcome,
        actorId: actor.userId,
        reason,
      });
      const result = response(
        requireCorrection(await this.corrections.find(id, connection)),
      );
      await this.attendance.appendAudit(connection, {
        correctionId: id,
        attendanceId: adjustment?.id,
        actorId: actor.userId,
        action,
        before: { correction: response(row), attendance: adjustment?.before },
        after: {
          correction: result,
          attendance: adjustment?.after,
          requestId: key,
          reviewReason: reason ?? undefined,
        },
      });
      return result;
    });
  }

  async list(request: ListCorrectionsRequest__Output, incoming: Metadata) {
    const { actor, metadata } = await this.peers.authenticate(incoming);
    const employeeId = request.employeeId?.toLowerCase();
    if (employeeId !== undefined && !uuidPattern.test(employeeId))
      throw invalid("Invalid employee ID.");
    if (
      actor.role === "ROLE_EMPLOYEE" &&
      employeeId !== undefined &&
      employeeId !== actor.employeeId
    ) {
      throw forbidden();
    }
    const { dateFrom, dateTo } = request;
    if (
      (dateFrom !== undefined && !isCalendarDate(dateFrom)) ||
      (dateTo !== undefined && !isCalendarDate(dateTo)) ||
      (dateFrom && dateTo && dateFrom > dateTo)
    ) {
      throw invalid("Invalid correction date range.");
    }
    const filter = correctionStatuses.find(
      (value) => request.status === `CORRECTION_STATUS_${value}`,
    );
    const pagination = listPage(
      request.pagination,
      attendanceConfig,
      correctionSortColumns,
      "createdAt",
    );
    if (
      !pagination ||
      (request.status !== undefined &&
        request.status !== "CORRECTION_STATUS_UNSPECIFIED" &&
        !filter)
    ) {
      throw invalid("Invalid correction pagination or filters.");
    }
    const employeeIds = await this.peers.matchingEmployees(
      request.employeeSearch,
      actor,
      metadata,
    );
    const { rows, totalItems } = await this.corrections.list({
      employeeId:
        actor.role === "ROLE_EMPLOYEE" ? actor.employeeId : employeeId,
      employeeIds,
      dateFrom,
      dateTo,
      status: filter,
      ...pagination,
    });
    return {
      corrections: rows.map(response),
      pageInfo: {
        page: pagination.page,
        pageSize: pagination.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pagination.pageSize),
      },
    };
  }

  async resolveEvidence(input: string, metadata: Metadata) {
    const { actor } = await this.peers.authenticate(metadata);
    const row = requireCorrection(
      await this.corrections.find(correctionId(input)),
    );
    if (
      (actor.role === "ROLE_EMPLOYEE" && row.employeeId !== actor.employeeId) ||
      !row.evidenceFileId
    ) {
      throw attendanceError(status.NOT_FOUND, "Evidence file not found.");
    }
    return { ownerId: row.employeeId, fileId: row.evidenceFileId };
  }

  private async appendManualCheckpoints(
    connection: PoolConnection,
    row: CorrectionRow,
    actorId: string,
  ) {
    const daily = await this.attendance.lockDay(
      connection,
      row.employeeId,
      row.attendanceDate,
      actorId,
    );
    if (!daily)
      throw attendanceError(
        status.FAILED_PRECONDITION,
        "Attendance day is unavailable.",
      );
    const checkpoints = [
      ["CHECK_IN", row.requestedCheckInAt],
      ["CHECK_OUT", row.requestedCheckOutAt],
    ] as const;
    for (const [kind, capturedAt] of checkpoints) {
      if (!capturedAt) continue;
      await this.attendance.appendCheckpoint(connection, daily.id, {
        id: randomUUID(),
        employeeId: row.employeeId,
        source: "MANUAL",
        kind,
        fileId: row.evidenceFileId,
        capturedAt,
        requestId: `correction:${row.id}:${kind}`,
        actorId,
      });
    }
    const updated = await this.attendance.recalculate(
      connection,
      daily,
      actorId,
    );
    return {
      id: daily.id,
      before: attendanceSummary(daily),
      after: attendanceSummary(updated),
    };
  }
}
