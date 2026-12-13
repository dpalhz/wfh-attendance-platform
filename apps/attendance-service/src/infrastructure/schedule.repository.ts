import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

interface ScheduleRow extends RowDataPacket {
  startTime: string;
  endTime: string;
  timezone: string;
  effectiveFrom: string;
}

@Injectable()
export class ScheduleRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findEffective(date: string): Promise<ScheduleRow | undefined> {
    const [rows] = await this.database.pool.execute<ScheduleRow[]>(
      `SELECT LEFT(start_time, 5) AS startTime, LEFT(end_time, 5) AS endTime,
              timezone, effective_from AS effectiveFrom
       FROM work_schedules
       WHERE effective_from <= ? AND deleted_at IS NULL
       ORDER BY effective_from DESC LIMIT 1`,
      [date],
    );
    return rows[0];
  }

  transaction<T>(work: (connection: PoolConnection) => Promise<T>) {
    return this.database.transaction(work);
  }

  async save(
    connection: PoolConnection,
    input: Pick<
      ScheduleRow,
      "startTime" | "endTime" | "timezone" | "effectiveFrom"
    >,
    actorId: string,
  ) {
    const { startTime, endTime, timezone, effectiveFrom } = input;
    await connection.execute(
      `INSERT INTO work_schedules
         (id, start_time, end_time, timezone, effective_from, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?) AS proposed
       ON DUPLICATE KEY UPDATE start_time = proposed.start_time, end_time = proposed.end_time,
         timezone = proposed.timezone, updated_by = proposed.updated_by,
         deleted_at = NULL, deleted_by = NULL`,
      [
        randomUUID(),
        startTime,
        endTime,
        timezone,
        effectiveFrom,
        actorId,
        actorId,
      ],
    );
  }
}
