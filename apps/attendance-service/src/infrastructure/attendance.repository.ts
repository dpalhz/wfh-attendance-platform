import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { AttendanceStatus, Punctuality } from "@wfh/contracts";
import type { DailyAttendanceCounts__Output } from "@wfh/contracts/generated/attendance/v1/DailyAttendanceCounts";
import type { EmployeeEligibilityWindow__Output } from "@wfh/contracts/generated/common/v1/EmployeeEligibilityWindow";
import { MysqlDatabase } from "@wfh/runtime";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { attendanceConfig } from "../config";
import { addEmployeeListPredicates } from "./employee-list-predicates";

export type CheckpointKind = "CHECK_IN" | "CHECK_OUT";

export interface AttendanceRow extends RowDataPacket {
  id: string;
  employeeId: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInFileId: string | null;
  checkOutFileId: string | null;
  late: 0 | 1 | null;
}

export interface RecordedCheckpoint extends AttendanceRow {
  checkpointKind: CheckpointKind;
  fileId: string | null;
}

interface CheckpointFields {
  id: string;
  employeeId: string;
  kind: CheckpointKind;
  requestId: string;
  actorId: string;
}

export type NormalCheckpoint = CheckpointFields & {
  source: "NORMAL";
  fileId: string;
  capturedAt: Date;
};

type ManualCheckpoint = CheckpointFields & {
  source: "MANUAL";
  fileId: string | null;
  capturedAt: string;
};

type AuditAction =
  | "CHECKPOINT_RECORDED"
  | "CORRECTION_SUBMITTED"
  | "CORRECTION_APPROVED"
  | "CORRECTION_REJECTED"
  | "CORRECTION_CANCELLED";

interface EffectiveCheckpoint extends RowDataPacket {
  kind: CheckpointKind;
  capturedAt: string;
  fileId: string | null;
}

interface AttendanceListFilters {
  employeeId?: string;
  employeeIds?: string[];
  dateFrom?: string;
  dateTo?: string;
  status?: AttendanceStatus;
  punctuality?: Punctuality;
  offset: number;
  pageSize: number;
  orderBy: string;
}

const late = `(TIME(CONVERT_TZ(a.check_in_at, '+00:00', ?)) >
  (SELECT start_time FROM work_schedules
   WHERE effective_from <= a.attendance_date AND deleted_at IS NULL
   ORDER BY effective_from DESC LIMIT 1))`;

const fields = `a.id, a.employee_id AS employeeId, a.attendance_date AS attendanceDate,
                a.check_in_at AS checkInAt, a.check_out_at AS checkOutAt,
                a.check_in_file_id AS checkInFileId, a.check_out_file_id AS checkOutFileId, ${late} AS late`;

export const attendanceSortColumns = {
  attendanceDate: "a.attendance_date",
  employeeId: "a.employee_id",
  checkInAt: "a.check_in_at",
  checkOutAt: "a.check_out_at",
  punctuality: "late",
};

const statusPredicates: Record<AttendanceStatus, string> = {
  COMPLETE: "a.check_in_at IS NOT NULL AND a.check_out_at IS NOT NULL",
  CHECK_IN_ONLY: "a.check_in_at IS NOT NULL AND a.check_out_at IS NULL",
  CHECK_OUT_ONLY: "a.check_in_at IS NULL AND a.check_out_at IS NOT NULL",
};

@Injectable()
export class AttendanceRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async effectivePhoto(attendanceId: string, kind: CheckpointKind) {
    const [rows] = await this.database.pool.execute<
      (RowDataPacket & {
        ownerId: string;
        fileId: string;
        source: "NORMAL" | "MANUAL";
      })[]
    >(
      `SELECT a.employee_id AS ownerId, c.file_id AS fileId, c.source
       FROM attendances a
       JOIN attendance_checkpoints c ON c.attendance_id = a.id AND c.employee_id = a.employee_id
         AND c.type = ? AND c.deleted_at IS NULL
         AND c.file_id = IF(c.type = 'CHECK_IN', a.check_in_file_id, a.check_out_file_id)
         AND c.captured_at = IF(c.type = 'CHECK_IN', a.check_in_at, a.check_out_at)
       WHERE a.id = ? AND a.deleted_at IS NULL LIMIT 1`,
      [kind, attendanceId],
    );
    return rows[0];
  }

  async findRecordedCheckpoint(
    requestId: string,
  ): Promise<RecordedCheckpoint | null> {
    const [rows] = await this.database.pool.execute<RecordedCheckpoint[]>(
      `SELECT ${fields}, c.type AS checkpointKind, c.file_id AS fileId
       FROM attendance_checkpoints c
       JOIN attendances a ON a.id = c.attendance_id
       WHERE c.request_id = ? AND c.source = 'NORMAL'
         AND c.deleted_at IS NULL AND a.deleted_at IS NULL`,
      [attendanceConfig.timezone, requestId],
    );
    return rows[0] ?? null;
  }

  async findByEmployeeDate(
    employeeId: string,
    date: string,
    connection?: PoolConnection,
  ): Promise<AttendanceRow | null> {
    const [rows] = await (connection ?? this.database.pool).execute<
      AttendanceRow[]
    >(
      `SELECT ${fields} FROM attendances a
       WHERE a.employee_id = ? AND a.attendance_date = ? AND a.deleted_at IS NULL
       ${connection ? "FOR UPDATE" : ""}`,
      [attendanceConfig.timezone, employeeId, date],
    );

    return rows[0] ?? null;
  }

  async lockDay(
    connection: PoolConnection,
    employeeId: string,
    date: string,
    actorId: string,
  ) {
    await connection.execute(
      `INSERT INTO attendances (id, employee_id, attendance_date, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = id`,
      [randomUUID(), employeeId, date, actorId, actorId],
    );
    return this.findByEmployeeDate(employeeId, date, connection);
  }

  async appendCheckpoint(
    connection: PoolConnection,
    attendanceId: string,
    checkpoint: NormalCheckpoint | ManualCheckpoint,
  ) {
    await connection.execute(
      `INSERT INTO attendance_checkpoints
        (id, attendance_id, employee_id, type, captured_at, file_id, source, request_id, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        checkpoint.id,
        attendanceId,
        checkpoint.employeeId,
        checkpoint.kind,
        checkpoint.capturedAt,
        checkpoint.fileId,
        checkpoint.source,
        checkpoint.requestId,
        checkpoint.actorId,
        checkpoint.actorId,
      ],
    );
  }

  async recalculate(
    connection: PoolConnection,
    attendance: AttendanceRow,
    actorId: string,
  ) {
    const [checkpoints] = await connection.execute<EffectiveCheckpoint[]>(
      `(SELECT type AS kind, captured_at AS capturedAt, file_id AS fileId
        FROM attendance_checkpoints
        WHERE attendance_id = ? AND type = 'CHECK_IN' AND deleted_at IS NULL
        ORDER BY captured_at ASC, created_at ASC, id ASC LIMIT 1)
       UNION ALL
       (SELECT type AS kind, captured_at AS capturedAt, file_id AS fileId
        FROM attendance_checkpoints
        WHERE attendance_id = ? AND type = 'CHECK_OUT' AND deleted_at IS NULL
        ORDER BY captured_at DESC, created_at DESC, id DESC LIMIT 1)`,
      [attendance.id, attendance.id],
    );
    const checkIn = checkpoints.find(
      (checkpoint) => checkpoint.kind === "CHECK_IN",
    );
    const checkOut = checkpoints.find(
      (checkpoint) => checkpoint.kind === "CHECK_OUT",
    );
    const updated: AttendanceRow = {
      ...attendance,
      checkInAt: checkIn?.capturedAt ?? null,
      checkInFileId: checkIn?.fileId ?? null,
      checkOutAt: checkOut?.capturedAt ?? null,
      checkOutFileId: checkOut?.fileId ?? null,
    };
    await connection.execute(
      `UPDATE attendances
       SET check_in_at = ?, check_in_file_id = ?, check_out_at = ?, check_out_file_id = ?, updated_by = ?
       WHERE id = ?`,
      [
        updated.checkInAt,
        updated.checkInFileId,
        updated.checkOutAt,
        updated.checkOutFileId,
        actorId,
        attendance.id,
      ],
    );
    const result = await this.findByEmployeeDate(
      attendance.employeeId,
      attendance.attendanceDate,
      connection,
    );
    if (!result)
      throw new Error("Attendance day disappeared during recalculation.");
    return result;
  }

  async appendAudit(
    connection: PoolConnection,
    input: {
      attendanceId?: string;
      correctionId?: string;
      actorId: string;
      action: AuditAction;
      before: object | null;
      after: object;
    },
  ) {
    await connection.execute(
      `INSERT INTO attendance_audit_logs
        (id, attendance_id, correction_id, actor_id, action, before_data, after_data, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(),
        input.attendanceId ?? null,
        input.correctionId ?? null,
        input.actorId,
        input.action,
        input.before ? JSON.stringify(input.before) : null,
        JSON.stringify(input.after),
        input.actorId,
        input.actorId,
      ],
    );
  }

  list(filters: AttendanceListFilters) {
    const predicates = ["a.deleted_at IS NULL"];
    const parameters: (string | number)[] = [];
    addEmployeeListPredicates(predicates, parameters, filters);
    if (filters.dateFrom) {
      predicates.push("a.attendance_date >= ?");
      parameters.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      predicates.push("a.attendance_date <= ?");
      parameters.push(filters.dateTo);
    }
    if (filters.status) {
      predicates.push(statusPredicates[filters.status]);
    }
    if (filters.punctuality) {
      predicates.push(`${late} = ?`);
      parameters.push(
        attendanceConfig.timezone,
        filters.punctuality === "LATE" ? 1 : 0,
      );
    }
    const where = predicates.join(" AND ");
    return this.database.transaction(async (connection) => {
      const [counts] = await connection.execute<
        ({ totalItems: number } & RowDataPacket)[]
      >(
        `SELECT COUNT(*) AS totalItems FROM attendances a WHERE ${where}`,
        parameters,
      );
      const [rows] = await connection.execute<AttendanceRow[]>(
        `SELECT ${fields} FROM attendances a WHERE ${where}
         ORDER BY ${filters.orderBy}, a.employee_id ASC, a.attendance_date DESC LIMIT ? OFFSET ?`,
        [
          attendanceConfig.timezone,
          ...parameters,
          filters.pageSize,
          filters.offset,
        ],
      );
      return { rows, totalItems: counts[0].totalItems };
    });
  }

  async dailyCounts(
    dateFrom: string,
    dateTo: string,
    windows: EmployeeEligibilityWindow__Output[],
  ) {
    const [rows] = await this.database.pool.execute<
      (RowDataPacket & DailyAttendanceCounts__Output)[]
    >(
      `WITH daily_rows AS (
          SELECT a.attendance_date AS date,
                 a.check_in_at AS checkIn, a.check_out_at AS checkOut, ${late} AS late,
                 e.employee_id IS NOT NULL AS eligible
          FROM attendances a
          LEFT JOIN JSON_TABLE(?, '$[*]' COLUMNS (
            employee_id CHAR(36) CHARACTER SET utf8mb4 PATH '$.employeeId',
            first_day DATE PATH '$.firstDay',
            last_day DATE PATH '$.lastDay'
          )) AS e ON a.employee_id = e.employee_id COLLATE utf8mb4_0900_ai_ci
            AND a.attendance_date BETWEEN e.first_day AND e.last_day
          WHERE a.deleted_at IS NULL AND a.attendance_date BETWEEN ? AND ?
        )
        SELECT date, COUNT(checkIn) AS checkedIn, COUNT(checkOut) AS checkedOut,
               COUNT(CASE WHEN late = 0 THEN 1 END) AS onTime,
               COUNT(CASE WHEN late = 1 THEN 1 END) AS late,
               COUNT(CASE WHEN eligible AND checkIn IS NOT NULL THEN 1 END) AS eligibleCheckedIn,
               COUNT(CASE WHEN eligible AND checkOut IS NOT NULL THEN 1 END) AS eligibleCheckedOut,
               COUNT(CASE WHEN eligible AND late = 0 THEN 1 END) AS eligibleOnTime,
               COUNT(CASE WHEN eligible AND late = 1 THEN 1 END) AS eligibleLate
        FROM daily_rows GROUP BY date ORDER BY date`,
      [attendanceConfig.timezone, JSON.stringify(windows), dateFrom, dateTo],
    );
    return rows;
  }

  transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return this.database.transaction(work);
  }
}
