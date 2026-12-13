import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export type EmployeeStatus = "ACTIVE" | "INACTIVE";
export type EmployeeLifecycle = "PROVISIONING" | "READY" | "DELETING";

export interface EmployeeRow extends RowDataPacket {
  id: string;
  employeeNumber: string;
  fullName: string;
  emailEncrypted: Buffer;
  emailBlindIndex: Buffer;
  status: EmployeeStatus;
  lifecycleState: EmployeeLifecycle;
  createdBy: string | null;
  updatedBy: string | null;
  deletedAt: string | null;
}

export interface EmployeeWrite {
  employeeNumber: string;
  fullName: string;
  emailEncrypted: Buffer;
  emailBlindIndex: Buffer;
}

const fields = `id, employee_number AS employeeNumber, full_name AS fullName,
                email_encrypted AS emailEncrypted, email_blind_index AS emailBlindIndex,
                status, lifecycle_state AS lifecycleState, created_by AS createdBy,
                updated_by AS updatedBy, deleted_at AS deletedAt`;
const visible = "deleted_at IS NULL AND lifecycle_state = 'READY'";
const textSearch =
  "employee_number LIKE ? ESCAPE '!' OR full_name LIKE ? ESCAPE '!'";

export const employeeSortColumns = {
  createdAt: "created_at",
  fullName: "full_name",
  employeeNumber: "employee_number",
  status: "status",
};

function searchPattern(search: string) {
  return `%${search.replace(/[!%_]/g, "!$&")}%`;
}

@Injectable()
export class EmployeeRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findByEmailBlindIndex(blindIndex: Buffer): Promise<EmployeeRow | null> {
    const [rows] = await this.database.pool.execute<EmployeeRow[]>(
      `SELECT ${fields} FROM employees WHERE active_email_blind_index = ? AND ${visible}`,
      [blindIndex],
    );

    return rows[0] ?? null;
  }

  async findById(id: string): Promise<EmployeeRow | null> {
    const [rows] = await this.database.pool.execute<EmployeeRow[]>(
      `SELECT ${fields} FROM employees WHERE id = ? AND ${visible}`,
      [id],
    );
    return rows[0] ?? null;
  }

  async list(input: {
    pageSize: number;
    offset: number;
    status?: EmployeeStatus;
    search?: string;
    emailIndex?: Buffer;
    orderBy: string;
  }) {
    const predicates = [visible];
    const parameters: (string | Buffer)[] = [];
    if (input.status) {
      predicates.push("status = ?");
      parameters.push(input.status);
    }
    if (input.search) {
      const pattern = searchPattern(input.search);
      predicates.push(
        input.emailIndex
          ? `(${textSearch} OR active_email_blind_index = ?)`
          : `(${textSearch})`,
      );
      parameters.push(pattern, pattern);
      if (input.emailIndex) {
        parameters.push(input.emailIndex);
      }
    }
    const where = predicates.join(" AND ");
    return this.database.transaction(async (connection) => {
      const [total] = await connection.execute<
        ({ totalItems: number } & RowDataPacket)[]
      >(
        `SELECT COUNT(*) AS totalItems FROM employees WHERE ${where}`,
        parameters,
      );
      const [rows] = await connection.execute<EmployeeRow[]>(
        `SELECT ${fields} FROM employees WHERE ${where}
         ORDER BY ${input.orderBy}, id ASC LIMIT ? OFFSET ?`,
        [...parameters, input.pageSize, input.offset],
      );
      return { rows, totalItems: total[0].totalItems };
    });
  }

  async searchEmployeeIds(search: string) {
    const pattern = searchPattern(search);
    const [rows] = await this.database.pool.execute<
      (RowDataPacket & { id: string })[]
    >(
      `SELECT id FROM employees
       WHERE lifecycle_state IN ('READY', 'DELETING') AND (${textSearch})`,
      [pattern, pattern],
    );
    return rows;
  }

  async identities(ids: string[]) {
    const [rows] = await this.database.pool.execute<
      (RowDataPacket & {
        employeeId: string;
        employeeNumber: string;
        fullName: string;
      })[]
    >(
      `SELECT id AS employeeId, employee_number AS employeeNumber, full_name AS fullName
       FROM employees WHERE lifecycle_state IN ('READY', 'DELETING')
         AND id IN (${ids.map(() => "?").join(", ")})`,
      ids,
    );
    return rows;
  }

  async insertDraft(id: string, actorId: string, input: EmployeeWrite) {
    await this.database.pool.execute(
      `INSERT INTO employees (id, employee_number, full_name, email_encrypted, email_blind_index,
          status, lifecycle_state, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, 'INACTIVE', 'PROVISIONING', ?, ?)`,
      [
        id,
        input.employeeNumber,
        input.fullName,
        input.emailEncrypted,
        input.emailBlindIndex,
        actorId,
        actorId,
      ],
    );
  }

  async lock(
    connection: PoolConnection,
    id: string,
  ): Promise<EmployeeRow | null> {
    const [rows] = await connection.execute<EmployeeRow[]>(
      `SELECT ${fields} FROM employees WHERE id = ? FOR UPDATE`,
      [id],
    );
    return rows[0] ?? null;
  }

  async markReady(connection: PoolConnection, id: string, actorId: string) {
    await connection.execute(
      `UPDATE employees SET lifecycle_state = 'READY', status = 'ACTIVE',
              activated_at = UTC_TIMESTAMP(6), updated_by = ? WHERE id = ?`,
      [actorId, id],
    );
  }

  async eligibilityWindows(dateFrom: string, dateTo: string, timezone: string) {
    // Historical employees predate activated_at. Their creation timestamp is the earliest known start.
    const [rows] = await this.database.pool.execute<
      (RowDataPacket & {
        employeeId: string;
        firstDay: string;
        lastDay: string;
      })[]
    >(
      `WITH employee_days AS (
          SELECT id AS employeeId,
                 DATE(CONVERT_TZ(COALESCE(activated_at, created_at), '+00:00', ?)) AS started,
                 DATE(CONVERT_TZ(deleted_at, '+00:00', ?)) AS ended
          FROM employees
          WHERE lifecycle_state IN ('READY', 'DELETING')
            AND (status = 'ACTIVE' OR deleted_at IS NOT NULL)
        )
        SELECT employeeId, GREATEST(started, ?) AS firstDay,
               LEAST(COALESCE(ended, ?), ?) AS lastDay
        FROM employee_days
        WHERE started <= ? AND (ended IS NULL OR (ended >= ? AND ended >= started))`,
      [timezone, timezone, dateFrom, dateTo, dateTo, dateTo, dateFrom],
    );
    return rows;
  }

  async update(
    connection: PoolConnection,
    id: string,
    actorId: string,
    input: EmployeeWrite,
  ) {
    await connection.execute(
      `UPDATE employees SET employee_number = ?, full_name = ?, email_encrypted = ?,
          email_blind_index = ?, updated_by = ? WHERE id = ?`,
      [
        input.employeeNumber,
        input.fullName,
        input.emailEncrypted,
        input.emailBlindIndex,
        actorId,
        id,
      ],
    );
  }

  async requestDeletion(
    connection: PoolConnection,
    id: string,
    actorId: string,
  ) {
    await connection.execute(
      "UPDATE employees SET lifecycle_state = 'DELETING', updated_by = ? WHERE id = ?",
      [actorId, id],
    );
  }

  async softDelete(
    connection: PoolConnection,
    id: string,
    actorId: string | null,
  ) {
    await connection.execute(
      `UPDATE employees SET status = 'INACTIVE', deleted_at = UTC_TIMESTAMP(6),
          deleted_by = ?, updated_by = ? WHERE id = ?`,
      [actorId, actorId, id],
    );
  }

  async staleOperations(staleAfterSeconds: number, limit: number) {
    const [rows] = await this.database.pool.execute<
      ({
        id: string;
        lifecycleState: Exclude<EmployeeLifecycle, "READY">;
      } & RowDataPacket)[]
    >(
      `SELECT id, lifecycle_state AS lifecycleState FROM employees
       WHERE deleted_at IS NULL AND lifecycle_state IN ('PROVISIONING', 'DELETING')
         AND updated_at <= TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(6))
       ORDER BY updated_at, id LIMIT ?`,
      [-staleAfterSeconds, limit],
    );
    return rows;
  }

  transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return this.database.transaction(work);
  }
}
