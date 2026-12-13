import { Injectable } from "@nestjs/common";
import type { CorrectionStatus } from "@wfh/contracts";
import { MysqlDatabase } from "@wfh/runtime";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { attendanceConfig } from "../config";
import { addEmployeeListPredicates } from "./employee-list-predicates";

export interface CorrectionInput {
  attendanceDate: string;
  requestedCheckInAt: string | null;
  requestedCheckOutAt: string | null;
  reason: string;
  evidenceFileId: string | null;
}

export interface CorrectionRow extends CorrectionInput, RowDataPacket {
  id: string;
  employeeId: string;
  status: CorrectionStatus;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

interface DecisionAudit extends RowDataPacket {
  actorId: string;
  action: string;
  requestId: string;
  reviewReason: string | null;
}

const fields = `id, employee_id AS employeeId, attendance_date AS attendanceDate,
  requested_check_in_at AS requestedCheckInAt, requested_check_out_at AS requestedCheckOutAt,
  reason, evidence_file_id AS evidenceFileId, status, created_at AS createdAt,
  reviewed_by AS reviewedBy, reviewed_at AS reviewedAt, rejection_reason AS rejectionReason`;

export const correctionSortColumns = {
  createdAt: "created_at",
  attendanceDate: "attendance_date",
  reviewedAt: "reviewed_at",
  employeeId: "employee_id",
  status: "status",
};

@Injectable()
export class CorrectionRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async find(
    id: string,
    connection?: PoolConnection,
  ): Promise<CorrectionRow | null> {
    const [rows] = await (connection ?? this.database.pool).execute<
      CorrectionRow[]
    >(
      `SELECT ${fields} FROM attendance_corrections
       WHERE id = ? AND deleted_at IS NULL ${connection ? "FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0] ?? null;
  }

  async insert(
    connection: PoolConnection,
    input: CorrectionInput & {
      id: string;
      employeeId: string;
      actorId: string;
    },
  ) {
    await connection.execute(
      `INSERT INTO attendance_corrections
        (id, employee_id, attendance_date, requested_check_in_at, requested_check_out_at, reason,
         evidence_file_id, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.employeeId,
        input.attendanceDate,
        input.requestedCheckInAt,
        input.requestedCheckOutAt,
        input.reason,
        input.evidenceFileId,
        input.actorId,
        input.actorId,
      ],
    );
  }

  async updateDecision(
    connection: PoolConnection,
    input: {
      id: string;
      status: Exclude<CorrectionStatus, "PENDING">;
      actorId: string;
      reason: string | null;
    },
  ) {
    const reviewer = input.status === "CANCELLED" ? null : input.actorId;
    await connection.execute(
      `UPDATE attendance_corrections
       SET status = ?, reviewed_by = ?, reviewed_at = IF(? IS NULL, NULL, UTC_TIMESTAMP(6)),
           rejection_reason = ?, updated_by = ?
       WHERE id = ?`,
      [
        input.status,
        reviewer,
        reviewer,
        input.status === "REJECTED" ? input.reason : null,
        input.actorId,
        input.id,
      ],
    );
  }

  async findDecision(
    connection: PoolConnection,
    id: string,
  ): Promise<DecisionAudit | null> {
    const [rows] = await connection.execute<DecisionAudit[]>(
      `SELECT actor_id AS actorId, action,
          JSON_UNQUOTE(JSON_EXTRACT(after_data, '$.requestId')) AS requestId,
          JSON_UNQUOTE(JSON_EXTRACT(after_data, '$.reviewReason')) AS reviewReason
       FROM attendance_audit_logs
       WHERE correction_id = ? AND action IN ('CORRECTION_APPROVED', 'CORRECTION_REJECTED', 'CORRECTION_CANCELLED')
         AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [id],
    );
    return rows[0] ?? null;
  }

  list(filters: {
    employeeId?: string;
    employeeIds?: string[];
    status?: CorrectionStatus;
    dateFrom?: string;
    dateTo?: string;
    offset: number;
    pageSize: number;
    orderBy: string;
  }) {
    const predicates = ["deleted_at IS NULL"];
    const parameters: (string | number)[] = [];
    addEmployeeListPredicates(predicates, parameters, filters);
    if (filters.status) {
      predicates.push("status = ?");
      parameters.push(filters.status);
    }
    if (filters.dateFrom) {
      predicates.push("created_at >= CONVERT_TZ(?, ?, '+00:00')");
      parameters.push(
        `${filters.dateFrom} 00:00:00`,
        attendanceConfig.timezone,
      );
    }
    if (filters.dateTo) {
      predicates.push("created_at <= CONVERT_TZ(?, ?, '+00:00')");
      parameters.push(
        `${filters.dateTo} 23:59:59.999999`,
        attendanceConfig.timezone,
      );
    }
    const where = predicates.join(" AND ");
    return this.database.transaction(async (connection) => {
      const [counts] = await connection.execute<
        ({ totalItems: number } & RowDataPacket)[]
      >(
        `SELECT COUNT(*) AS totalItems FROM attendance_corrections WHERE ${where}`,
        parameters,
      );
      const [rows] = await connection.execute<CorrectionRow[]>(
        `SELECT ${fields} FROM attendance_corrections WHERE ${where}
         ORDER BY ${filters.orderBy}, id ASC LIMIT ? OFFSET ?`,
        [...parameters, filters.pageSize, filters.offset],
      );
      return { rows, totalItems: counts[0].totalItems };
    });
  }
}
