import type { Attendance } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { AttendanceRow } from "../infrastructure/attendance.repository";
import { utcTimestamp } from "./attendance-dates";

export function attendanceSummary(row: AttendanceRow): Attendance {
  return {
    attendanceId: row.id,
    employeeId: row.employeeId,
    attendanceDate: row.attendanceDate,
    checkInAt: utcTimestamp(row.checkInAt),
    checkOutAt: utcTimestamp(row.checkOutAt),
    checkInFileId: row.checkInFileId ?? undefined,
    checkOutFileId: row.checkOutFileId ?? undefined,
    punctuality:
      row.late === null
        ? undefined
        : row.late
          ? "PUNCTUALITY_LATE"
          : "PUNCTUALITY_ON_TIME",
  };
}
