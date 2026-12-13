import { Injectable } from "@nestjs/common";
import type { StoragePurpose } from "@wfh/contracts";
import { MysqlDatabase } from "@wfh/runtime";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export interface StorageFileRow extends RowDataPacket {
  id: string;
  ownerId: string;
  purpose: StoragePurpose;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  status: "PENDING" | "READY";
}

type PendingFile = Pick<
  StorageFileRow,
  "id" | "ownerId" | "purpose" | "objectKey" | "mimeType" | "sizeBytes"
>;
const fields = `id, owner_id AS ownerId, purpose, object_key AS objectKey,
                mime_type AS mimeType, size_bytes AS sizeBytes, status`;

@Injectable()
export class StorageRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async insertPending(file: PendingFile, actorId: string) {
    await this.database.pool.execute(
      `INSERT INTO files (id, owner_id, purpose, object_key, mime_type, size_bytes, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        file.id,
        file.ownerId,
        file.purpose,
        file.objectKey,
        file.mimeType,
        file.sizeBytes,
        actorId,
        actorId,
      ],
    );
  }

  async findOwnedFile(
    id: string,
    ownerId: string,
    connection?: PoolConnection,
  ): Promise<StorageFileRow | null> {
    const [rows] = await (connection ?? this.database.pool).execute<
      StorageFileRow[]
    >(
      `SELECT ${fields} FROM files
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
       ${connection ? "FOR UPDATE" : ""}`,
      [id, ownerId],
    );

    return rows[0] ?? null;
  }

  async markReady(connection: PoolConnection, id: string, actorId: string) {
    await connection.execute(
      `UPDATE files SET status = 'READY', confirmed_at = UTC_TIMESTAMP(6),
          updated_by = ? WHERE id = ?`,
      [actorId, id],
    );
  }

  async expiredPendingIds(retentionSeconds: number, limit: number) {
    const [rows] = await this.database.pool.execute<
      ({ id: string } & RowDataPacket)[]
    >(
      `SELECT id FROM files
       WHERE status = 'PENDING' AND deleted_at IS NULL
         AND created_at <= TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(6))
       ORDER BY created_at, id LIMIT ?`,
      [-retentionSeconds, limit],
    );
    return rows.map((row) => row.id);
  }

  async lockExpiredPending(
    connection: PoolConnection,
    id: string,
    retentionSeconds: number,
  ) {
    const [rows] = await connection.execute<
      ({ objectKey: string } & RowDataPacket)[]
    >(
      `SELECT object_key AS objectKey FROM files
       WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
         AND created_at <= TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(6)) FOR UPDATE`,
      [id, -retentionSeconds],
    );
    return rows[0]?.objectKey;
  }

  async softDeletePending(connection: PoolConnection, id: string) {
    await connection.execute(
      `UPDATE files SET deleted_at = UTC_TIMESTAMP(6), updated_by = NULL WHERE id = ?`,
      [id],
    );
  }

  transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return this.database.transaction(work);
  }
}
