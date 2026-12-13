import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";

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

const userFields = `u.id, u.employee_id AS employeeId, u.username, u.password_hash AS passwordHash,
                    u.role, u.status, u.must_change_password AS mustChangePassword,
                    u.session_version AS sessionVersion`;

@Injectable()
export class AuthRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findUserByUsername(username: string): Promise<UserRow | null> {
    const [rows] = await this.database.pool.execute<UserRow[]>(
      `SELECT ${userFields}
       FROM users u
       WHERE u.username = ? AND u.deleted_at IS NULL`,
      [username],
    );

    return rows[0] ?? null;
  }

  async findEmployeeUser(employeeId: string): Promise<UserRow | null> {
    const [rows] = await this.database.pool.execute<UserRow[]>(
      `SELECT ${userFields} FROM users u
       WHERE u.employee_id = ? AND u.role = 'EMPLOYEE' AND u.deleted_at IS NULL`,
      [employeeId],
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

  async findUserForSession(
    userId: string,
    sessionId: string,
    sessionVersion: number,
    connection?: PoolConnection,
  ): Promise<UserRow | null> {
    const executor = connection ?? this.database.pool;
    const [rows] = await executor.execute<UserRow[]>(
      `SELECT ${userFields}
       FROM users u
       JOIN refresh_tokens t ON t.user_id = u.id
       WHERE u.id = ? AND t.id = ? AND u.session_version = ?
         AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
         AND t.revoked_at IS NULL AND t.deleted_at IS NULL
         AND t.expires_at > UTC_TIMESTAMP(6)`,
      [userId, sessionId, sessionVersion],
    );
    return rows[0] ?? null;
  }

  async lockActiveUser(
    connection: PoolConnection,
    userId: string,
  ): Promise<UserRow | null> {
    const [rows] = await connection.execute<UserRow[]>(
      `SELECT ${userFields}
       FROM users u
       WHERE u.id = ? AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       FOR UPDATE`,
      [userId],
    );
    return rows[0] ?? null;
  }

  async insertSession(
    connection: PoolConnection,
    sessionId: string,
    userId: string,
    tokenHash: Buffer,
    lifetimeSeconds: number,
  ) {
    await connection.execute(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_by, updated_by)
       VALUES (?, ?, ?, TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(6)), ?, ?)`,
      [sessionId, userId, tokenHash, lifetimeSeconds, userId, userId],
    );
  }

  async rotateSession(
    connection: PoolConnection,
    sessionId: string,
    userId: string,
    currentHash: Buffer,
    nextHash: Buffer,
    lifetimeSeconds: number,
  ): Promise<boolean> {
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE refresh_tokens
       SET token_hash = ?, expires_at = TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(6)), updated_by = ?
       WHERE id = ? AND user_id = ? AND token_hash = ?
         AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at > UTC_TIMESTAMP(6)`,
      [nextHash, lifetimeSeconds, userId, sessionId, userId, currentHash],
    );
    return result.affectedRows === 1;
  }

  async revokeRefreshToken(tokenHash: Buffer) {
    await this.database.pool.execute(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(6), updated_by = user_id
       WHERE token_hash = ? AND revoked_at IS NULL AND deleted_at IS NULL`,
      [tokenHash],
    );
  }

  async updatePassword(
    connection: PoolConnection,
    userId: string,
    nextHash: string,
    options: { actorId: string; mustChangePassword: boolean },
  ) {
    await connection.execute(
      `UPDATE users SET password_hash = ?, must_change_password = ?,
          session_version = session_version + 1, updated_by = ?
       WHERE id = ?`,
      [nextHash, options.mustChangePassword, options.actorId, userId],
    );
    await this.revokeUserSessions(connection, userId, options.actorId);
  }

  async revokeUserSessions(
    connection: PoolConnection,
    userId: string,
    actorId: string | null,
  ) {
    await connection.execute(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(6), updated_by = ?
       WHERE user_id = ? AND revoked_at IS NULL AND deleted_at IS NULL`,
      [actorId, userId],
    );
  }

  transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return this.database.transaction(work);
  }
}
