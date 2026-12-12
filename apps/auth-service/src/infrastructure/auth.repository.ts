import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type { RowDataPacket } from "mysql2/promise";

export interface UserRow extends RowDataPacket {
  id: string;
  employeeId: string | null;
  username: string;
  passwordHash: string;
  role: "ADMIN" | "EMPLOYEE";
  status: "ACTIVE" | "INACTIVE";
  mustChangePassword: 0 | 1;
  sessionVersion: number;
}

export interface RefreshTokenRow extends RowDataPacket {
  id: string;
  userId: string;
  expiresAt: string;
}

@Injectable()
export class AuthRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findUserByUsername(username: string): Promise<UserRow | null> {
    const [rows] = await this.database.pool.execute<UserRow[]>(
      `SELECT id, employee_id AS employeeId, username, password_hash AS passwordHash,
              role, status, must_change_password AS mustChangePassword,
              session_version AS sessionVersion
       FROM users
       WHERE username = ? AND deleted_at IS NULL`,
      [username],
    );

    return rows[0] ?? null;
  }

  async findActiveRefreshToken(
    tokenHash: Buffer,
  ): Promise<RefreshTokenRow | null> {
    const [rows] = await this.database.pool.execute<RefreshTokenRow[]>(
      `SELECT id, user_id AS userId, expires_at AS expiresAt
       FROM refresh_tokens
       WHERE token_hash = ? AND revoked_at IS NULL AND deleted_at IS NULL
         AND expires_at > UTC_TIMESTAMP(6)`,
      [tokenHash],
    );

    return rows[0] ?? null;
  }
}
