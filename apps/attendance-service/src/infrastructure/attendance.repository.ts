import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type { RowDataPacket } from "mysql2/promise";

export interface AttendanceRow extends RowDataPacket {
  id: string;
  employeeId: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInFileId: string | null;
  checkOutFileId: string | null;
}

@Injectable()
export class AttendanceRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findByEmployeeDate(
    employeeId: string,
    date: string,
  ): Promise<AttendanceRow | null> {
    const [rows] = await this.database.pool.execute<AttendanceRow[]>(
      `SELECT id, employee_id AS employeeId, attendance_date AS attendanceDate,
              check_in_at AS checkInAt, check_out_at AS checkOutAt,
              check_in_file_id AS checkInFileId, check_out_file_id AS checkOutFileId
       FROM attendances
       WHERE employee_id = ? AND attendance_date = ? AND deleted_at IS NULL`,
      [employeeId, date],
    );

    return rows[0] ?? null;
  }
}
