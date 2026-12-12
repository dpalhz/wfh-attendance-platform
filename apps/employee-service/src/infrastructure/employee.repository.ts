import { Injectable } from "@nestjs/common";
import { MysqlDatabase } from "@wfh/runtime";
import type { RowDataPacket } from "mysql2/promise";

export interface EmployeeRow extends RowDataPacket {
  id: string;
  employeeNumber: string;
  fullName: string;
  emailEncrypted: Buffer;
  status: "ACTIVE" | "INACTIVE";
}

@Injectable()
export class EmployeeRepository {
  constructor(private readonly database: MysqlDatabase) {}

  async findByEmailBlindIndex(blindIndex: Buffer): Promise<EmployeeRow | null> {
    const [rows] = await this.database.pool.execute<EmployeeRow[]>(
      `SELECT id, employee_number AS employeeNumber, full_name AS fullName,
              email_encrypted AS emailEncrypted, status
       FROM employees
       WHERE active_email_blind_index = ?`,
      [blindIndex],
    );

    return rows[0] ?? null;
  }
}
