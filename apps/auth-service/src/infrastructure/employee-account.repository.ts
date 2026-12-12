import { Injectable } from "@nestjs/common";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export interface ProvisioningRow extends RowDataPacket {
  employeeId: string;
  userId: string | null;
  cancelledAt: string | null;
}

@Injectable()
export class EmployeeAccountRepository {
  async lockProvisioning(
    connection: PoolConnection,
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
    connection: PoolConnection,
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
    connection: PoolConnection,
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
    connection: PoolConnection,
    employeeId: string,
    actorId: string | null,
  ) {
    const [rows] = await connection.execute<RowDataPacket[]>(
      "SELECT id FROM users WHERE employee_id = ? AND role = 'EMPLOYEE' FOR UPDATE",
      [employeeId],
    );
    const userId: unknown = rows[0]?.id;
    if (typeof userId === "string") {
      await this.disableUser(connection, userId, actorId);
    }
  }

  private async disableUser(
    connection: PoolConnection,
    userId: string,
    actorId: string | null,
  ) {
    await connection.execute(
      `UPDATE users SET status = 'INACTIVE', session_version = session_version + 1, updated_by = ?
       WHERE id = ? AND role = 'EMPLOYEE' AND status = 'ACTIVE' AND deleted_at IS NULL`,
      [actorId, userId],
    );
    await connection.execute(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(6), updated_by = ?
       WHERE user_id = ? AND revoked_at IS NULL AND deleted_at IS NULL`,
      [actorId, userId],
    );
  }
}
