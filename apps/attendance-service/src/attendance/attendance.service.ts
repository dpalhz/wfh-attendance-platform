import { randomUUID } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import { Injectable } from "@nestjs/common";
import {
  attendanceStatuses,
  punctualities,
  requestIdPattern,
  uuidPattern,
} from "@wfh/contracts";
import type { Attendance } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { AttendancePhotoRequest__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { GetDailyAttendanceCountsRequest__Output } from "@wfh/contracts/generated/attendance/v1/GetDailyAttendanceCountsRequest";
import type { ListAttendanceRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { RecordCheckpointRequest__Output } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import { isMonthDateRange, listPage } from "@wfh/runtime";
import { attendanceConfig } from "../config";
import {
  AttendanceRepository,
  attendanceSortColumns,
  type CheckpointKind,
  type NormalCheckpoint,
  type RecordedCheckpoint,
} from "../infrastructure/attendance.repository";
import { attendanceDay, isCalendarDate } from "./attendance-dates";
import { attendanceError } from "./attendance-errors";
import { AttendancePeers } from "./attendance-peers";
import { attendanceSummary } from "./attendance-summary";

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
  return attendanceSummary(recorded);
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
      source: "NORMAL",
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

  async list(request: ListAttendanceRequest__Output, incoming: Metadata) {
    const { actor, metadata } = await this.peers.authenticate(incoming);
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
    const attendanceStatus = attendanceStatuses.find(
      (value) => request.status === `ATTENDANCE_STATUS_${value}`,
    );
    const punctuality = punctualities.find(
      (value) => request.punctuality === `PUNCTUALITY_${value}`,
    );
    const pagination = listPage(
      request.pagination,
      attendanceConfig,
      attendanceSortColumns,
      "attendanceDate",
    );
    if (
      !pagination ||
      (request.status !== undefined &&
        request.status !== "ATTENDANCE_STATUS_UNSPECIFIED" &&
        !attendanceStatus) ||
      (request.punctuality !== undefined &&
        request.punctuality !== "PUNCTUALITY_UNSPECIFIED" &&
        !punctuality)
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid attendance pagination or filters.",
      );
    }
    const employeeIds = await this.peers.matchingEmployees(
      request.employeeSearch,
      actor,
      metadata,
    );
    const { rows, totalItems } = await this.repository.list({
      employeeId:
        actor.role === "ROLE_EMPLOYEE" ? actor.employeeId : requestedEmployeeId,
      employeeIds,
      dateFrom,
      dateTo,
      status: attendanceStatus,
      punctuality,
      ...pagination,
    });
    return {
      attendance: rows.map(attendanceSummary),
      pageInfo: {
        page: pagination.page,
        pageSize: pagination.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pagination.pageSize),
      },
    };
  }

  async dailyCounts(
    request: GetDailyAttendanceCountsRequest__Output,
    metadata: Metadata,
  ) {
    const { actor } = await this.peers.authenticate(metadata);
    if (actor.role !== "ROLE_ADMIN") {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    const { dateFrom, dateTo, windows } = request;
    if (
      !isMonthDateRange(dateFrom, dateTo) ||
      dateTo > attendanceDay(new Date())
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid attendance summary date range.",
      );
    }
    const ids = new Set<string>();
    for (const { employeeId, firstDay, lastDay } of windows) {
      const id = employeeId.toLowerCase();
      if (
        !uuidPattern.test(id) ||
        ids.has(id) ||
        !isMonthDateRange(firstDay, lastDay) ||
        firstDay < dateFrom ||
        lastDay > dateTo
      ) {
        throw attendanceError(
          status.INVALID_ARGUMENT,
          "Invalid employee eligibility window.",
        );
      }
      ids.add(id);
    }
    return {
      days: await this.repository.dailyCounts(dateFrom, dateTo, windows),
    };
  }

  async resolvePhoto(
    request: AttendancePhotoRequest__Output,
    metadata: Metadata,
  ) {
    const { actor } = await this.peers.authenticate(metadata);
    if (actor.role !== "ROLE_ADMIN") {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    if (!uuidPattern.test(request.attendanceId)) {
      throw attendanceError(status.INVALID_ARGUMENT, "Invalid attendance ID.");
    }
    const photo = await this.repository.effectivePhoto(
      request.attendanceId.toLowerCase(),
      kindOf(request.type),
    );
    if (!photo)
      throw attendanceError(status.NOT_FOUND, "Attendance photo not found.");
    return {
      ownerId: photo.ownerId,
      fileId: photo.fileId,
      correctionEvidence: photo.source === "MANUAL",
    };
  }

  private recordCheckpoint(date: string, checkpoint: NormalCheckpoint) {
    return this.repository.transaction(async (connection) => {
      const previous = await this.repository.lockDay(
        connection,
        checkpoint.employeeId,
        date,
        checkpoint.actorId,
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
      const result = attendanceSummary(after);
      await this.repository.appendAudit(connection, {
        action: "CHECKPOINT_RECORDED",
        attendanceId: previous.id,
        actorId: checkpoint.actorId,
        before: attendanceSummary(previous),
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
