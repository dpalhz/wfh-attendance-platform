import type { MysqlExecutor } from "@wfh/runtime";
import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { AuthRepository } from "./auth.repository";

export interface ProvisioningRow extends RowDataPacket {
  employeeId: string;
  userId: string | null;
  cancelledAt: string | null;
}

interface EmployeeAccountRow extends RowDataPacket {
  id: string;
  username: string;
  status: "ACTIVE" | "INACTIVE";
  deletedAt: string | null;
}

@Injectable()
export class EmployeeAccountRepository {
  constructor(private readonly authRepository: AuthRepository) {}

  async lockProvisioning(
    connection: MysqlExecutor,
    operationId: string,
    employeeId: string,
    actorId?: string,
  ): Promise<ProvisioningRow | null> {
    await connection.execute(
      `INSERT INTO employee_account_provisionings
         (operation_id, employee_id, created_by, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE operation_id = operation_id`,
      [operationId, employeeId, actorId ?? null, actorId ?? null],
    );
    const [rows] = await connection.execute<ProvisioningRow[]>(
      `SELECT employee_id AS employeeId, user_id AS userId, cancelled_at AS cancelledAt
       FROM employee_account_provisionings WHERE operation_id = ? FOR UPDATE`,
      [operationId],
    );
    return rows[0] ?? null;
  }

  async createUser(
    connection: MysqlExecutor,
    input: {
      id: string;
      employeeId: string;
      username: string;
      passwordHash: string;
      actorId: string;
    },
    operationId: string,
  ) {
    await connection.execute(
      `INSERT INTO users (id, employee_id, username, password_hash, role, must_change_password, created_by, updated_by)
       VALUES (?, ?, ?, ?, 'EMPLOYEE', TRUE, ?, ?)`,
      [
        input.id,
        input.employeeId,
        input.username,
        input.passwordHash,
        input.actorId,
        input.actorId,
      ],
    );
    await connection.execute(
      "UPDATE employee_account_provisionings SET user_id = ?, updated_by = ? WHERE operation_id = ?",
      [input.id, input.actorId, operationId],
    );
  }

  async cancel(
    connection: MysqlExecutor,
    operationId: string,
    userId: string | null,
  ) {
    if (userId) {
      await this.disableUser(connection, userId, null);
    }
    await connection.execute(
      "UPDATE employee_account_provisionings SET cancelled_at = UTC_TIMESTAMP(6), updated_by = NULL WHERE operation_id = ?",
      [operationId],
    );
  }

  async deactivate(
    connection: MysqlExecutor,
    employeeId: string,
    actorId: string | null,
  ) {
    const user = await this.lockAccount(connection, employeeId);
    if (user && (await this.disableUser(connection, user.id, actorId))) {
      await this.recordAudit(connection, user.id, actorId, "DEACTIVATED");
    }
  }

  async lockAccount(
    connection: MysqlExecutor,
    employeeId: string,
  ): Promise<EmployeeAccountRow | null> {
    const [rows] = await connection.execute<EmployeeAccountRow[]>(
      `SELECT id, username, status, deleted_at AS deletedAt FROM users
       WHERE employee_id = ? AND role = 'EMPLOYEE' FOR UPDATE`,
      [employeeId],
    );
    return rows[0] ?? null;
  }

  async recordAudit(
    connection: MysqlExecutor,
    userId: string,
    actorId: string | null,
    action: "PASSWORD_RESET" | "DEACTIVATED",
  ) {
    await connection.execute(
      "INSERT INTO employee_account_audit_logs (id, user_id, action, created_by, updated_by) VALUES (?, ?, ?, ?, ?)",
      [randomUUID(), userId, action, actorId, actorId],
    );
  }

  private async disableUser(
    connection: MysqlExecutor,
    userId: string,
    actorId: string | null,
  ) {
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE users SET status = 'INACTIVE', session_version = session_version + 1, updated_by = ?
       WHERE id = ? AND role = 'EMPLOYEE' AND status = 'ACTIVE' AND deleted_at IS NULL`,
      [actorId, userId],
    );
    await this.authRepository.revokeUserSessions(connection, userId, actorId);
    return result.affectedRows === 1;
  }
}
