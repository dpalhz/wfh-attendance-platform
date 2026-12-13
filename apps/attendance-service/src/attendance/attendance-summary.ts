import type { Attendance } from "@wfh/contracts/generated/attendance/v1/Attendance";
import { attendanceConfig } from "../config";
import type { AttendanceRow } from "../infrastructure/attendance.repository";
import { utcTimestamp } from "./attendance-dates";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: attendanceConfig.timezone,
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function attendanceSummary(row: AttendanceRow): Attendance {
  const checkInAt = utcTimestamp(row.checkInAt);
  let punctuality: Attendance["punctuality"];
  if (checkInAt && row.workStartTime) {
    const localTime = clock.format(new Date(checkInAt));
    const late =
      localTime > row.workStartTime ||
      (localTime === row.workStartTime &&
        Number(row.checkInAt?.split(".")[1]) > 0);
    punctuality = late ? "PUNCTUALITY_LATE" : "PUNCTUALITY_ON_TIME";
  }
  return {
    attendanceId: row.id,
    employeeId: row.employeeId,
    attendanceDate: row.attendanceDate,
    checkInAt,
    checkOutAt: utcTimestamp(row.checkOutAt),
    checkInFileId: row.checkInFileId ?? undefined,
    checkOutFileId: row.checkOutFileId ?? undefined,
    punctuality,
  };
}
