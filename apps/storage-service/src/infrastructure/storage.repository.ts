import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type { RowDataPacket } from "mysql2/promise";

export interface StorageFileRow extends RowDataPacket {
  id: string;
  ownerId: string;
  purpose: "CHECK_IN" | "CHECK_OUT" | "CORRECTION_EVIDENCE";
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  status: "PENDING" | "READY";
  confirmedAt: string | null;
}

@Injectable()
export class StorageRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findOwnedFile(
    id: string,
    ownerId: string,
  ): Promise<StorageFileRow | null> {
    const [rows] = await this.database.pool.execute<StorageFileRow[]>(
      `SELECT id, owner_id AS ownerId, purpose, object_key AS objectKey,
              mime_type AS mimeType, size_bytes AS sizeBytes, status,
              confirmed_at AS confirmedAt
       FROM files
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      [id, ownerId],
    );

    return rows[0] ?? null;
  }
}
