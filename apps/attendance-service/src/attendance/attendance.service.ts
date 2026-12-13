import { randomUUID } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import { Injectable } from "@nestjs/common";
import {
  attendanceStatuses,
  requestIdPattern,
  uuidPattern,
} from "@wfh/contracts";
import type { Attendance } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { ListAttendanceRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { RecordCheckpointRequest__Output } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import { attendanceConfig } from "../config";
import {
  AttendanceRepository,
  type AttendanceRow,
  type CheckpointKind,
  type NormalCheckpoint,
  type RecordedCheckpoint,
} from "../infrastructure/attendance.repository";
import {
  attendanceDay,
  isCalendarDate,
  utcTimestamp,
} from "./attendance-dates";
import { attendanceError } from "./attendance-errors";
import { AttendancePeers } from "./attendance-peers";

function summary(row: AttendanceRow): Attendance {
  return {
    attendanceId: row.id,
    employeeId: row.employeeId,
    attendanceDate: row.attendanceDate,
    checkInAt: utcTimestamp(row.checkInAt),
    checkOutAt: utcTimestamp(row.checkOutAt),
    checkInFileId: row.checkInFileId ?? undefined,
    checkOutFileId: row.checkOutFileId ?? undefined,
  };
}

function kindOf(type: RecordCheckpointRequest__Output["type"]): CheckpointKind {
  if (type === "CHECKPOINT_TYPE_CHECK_IN") return "CHECK_IN";
  if (type === "CHECKPOINT_TYPE_CHECK_OUT") return "CHECK_OUT";
  throw attendanceError(status.INVALID_ARGUMENT, "Invalid checkpoint type.");
}

function replay(
  recorded: RecordedCheckpoint,
  input: NormalCheckpoint,
): Attendance {
  if (
    recorded.employeeId !== input.employeeId ||
    recorded.checkpointKind !== input.kind ||
    recorded.fileId !== input.fileId
  ) {
    throw attendanceError(
      status.ALREADY_EXISTS,
      "Idempotency key is already in use.",
    );
  }
  return summary(recorded);
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly repository: AttendanceRepository,
    private readonly peers: AttendancePeers,
  ) {}

  async record(
    request: RecordCheckpointRequest__Output,
    incoming: Metadata,
  ): Promise<Attendance> {
    const capturedAt = new Date();
    const { actor, metadata } = await this.peers.authenticate(incoming);
    if (actor.role !== "ROLE_EMPLOYEE") {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    const kind = kindOf(request.type);
    if (
      !uuidPattern.test(request.fileId) ||
      !requestIdPattern.test(request.idempotencyKey)
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid file ID or idempotency key.",
      );
    }
    const checkpoint: NormalCheckpoint = {
      id: randomUUID(),
      capturedAt,
      employeeId: actor.employeeId,
      kind,
      fileId: request.fileId.toLowerCase(),
      requestId: request.idempotencyKey,
      actorId: actor.userId,
    };
    const existing = await this.repository.findRecordedCheckpoint(
      checkpoint.requestId,
    );
    if (existing) return replay(existing, checkpoint);

    const [eligibility, photo] = await Promise.all([
      this.peers.eligibility(actor.employeeId, metadata),
      this.peers.evidence(checkpoint.fileId, metadata),
    ]);
    if (!eligibility.active) {
      throw attendanceError(status.PERMISSION_DENIED, "Employee is inactive.");
    }
    if (
      photo.ownerId !== actor.employeeId ||
      photo.fileId !== checkpoint.fileId
    ) {
      throw attendanceError(status.NOT_FOUND, "Photo not found.");
    }
    if (photo.purpose !== `FILE_PURPOSE_${kind}`) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Photo purpose does not match the checkpoint.",
      );
    }
    if (photo.status !== "FILE_STATUS_READY") {
      throw attendanceError(
        status.FAILED_PRECONDITION,
        "Photo must be confirmed before recording attendance.",
      );
    }

    const date = attendanceDay(capturedAt);
    try {
      return await this.recordCheckpoint(date, checkpoint);
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error)) throw error;
      if (error.code === "ER_LOCK_DEADLOCK") {
        throw attendanceError(
          status.ABORTED,
          "Retry with the same idempotency key.",
        );
      }
      if (error.code !== "ER_DUP_ENTRY") throw error;
      const recorded = await this.repository.findRecordedCheckpoint(
        checkpoint.requestId,
      );
      if (recorded) return replay(recorded, checkpoint);
      throw attendanceError(
        status.ALREADY_EXISTS,
        "Photo already belongs to a checkpoint.",
      );
    }
  }

  async list(request: ListAttendanceRequest__Output, metadata: Metadata) {
    const { actor } = await this.peers.authenticate(metadata);
    const requestedEmployeeId = request.employeeId?.toLowerCase();
    if (
      requestedEmployeeId !== undefined &&
      !uuidPattern.test(requestedEmployeeId)
    ) {
      throw attendanceError(status.INVALID_ARGUMENT, "Invalid employee ID.");
    }
    if (
      actor.role === "ROLE_EMPLOYEE" &&
      requestedEmployeeId !== undefined &&
      requestedEmployeeId !== actor.employeeId
    ) {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }

    const { dateFrom, dateTo } = request;
    if (
      (dateFrom !== undefined && !isCalendarDate(dateFrom)) ||
      (dateTo !== undefined && !isCalendarDate(dateTo)) ||
      (dateFrom && dateTo && dateFrom > dateTo)
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid attendance date range.",
      );
    }
    const page = request.pagination?.page ?? 1;
    const attendanceStatus = attendanceStatuses.find(
      (value) => request.status === `ATTENDANCE_STATUS_${value}`,
    );
    const pageSize =
      request.pagination?.pageSize ?? attendanceConfig.defaultPageSize;
    const offset = (page - 1) * pageSize;
    if (
      page < 1 ||
      pageSize < 1 ||
      pageSize > attendanceConfig.maxPageSize ||
      !Number.isSafeInteger(offset) ||
      request.employeeSearch !== undefined ||
      request.punctuality !== undefined ||
      (request.status !== undefined &&
        request.status !== "ATTENDANCE_STATUS_UNSPECIFIED" &&
        !attendanceStatus) ||
      request.pagination?.sortBy !== undefined ||
      request.pagination?.sortOrder !== undefined
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid attendance pagination or filters.",
      );
    }
    const { rows, totalItems } = await this.repository.list({
      employeeId:
        actor.role === "ROLE_EMPLOYEE" ? actor.employeeId : requestedEmployeeId,
      dateFrom,
      dateTo,
      status: attendanceStatus,
      pageSize,
      offset,
    });
    return {
      attendance: rows.map(summary),
      pageInfo: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize),
      },
    };
  }

  private recordCheckpoint(date: string, checkpoint: NormalCheckpoint) {
    return this.repository.transaction(async (connection) => {
      await this.repository.ensureDay(
        connection,
        randomUUID(),
        date,
        checkpoint,
      );
      const previous = await this.repository.findByEmployeeDate(
        checkpoint.employeeId,
        date,
        connection,
      );
      if (!previous) {
        throw attendanceError(
          status.FAILED_PRECONDITION,
          "Attendance day is unavailable.",
        );
      }
      await this.repository.appendCheckpoint(
        connection,
        previous.id,
        checkpoint,
      );
      const after = await this.repository.recalculate(
        connection,
        previous,
        checkpoint.actorId,
      );
      const result = summary(after);
      await this.repository.appendAudit(connection, {
        id: randomUUID(),
        attendanceId: previous.id,
        actorId: checkpoint.actorId,
        before: summary(previous),
        after: {
          ...result,
          checkpoint: {
            id: checkpoint.id,
            type: checkpoint.kind,
            fileId: checkpoint.fileId,
            capturedAt: checkpoint.capturedAt.toISOString(),
            requestId: checkpoint.requestId,
          },
        },
      });
      return result;
    });
  }
}
