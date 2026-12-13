export const attendanceStatuses = [
  "COMPLETE",
  "CHECK_IN_ONLY",
  "CHECK_OUT_ONLY",
] as const;

export type AttendanceStatus = (typeof attendanceStatuses)[number];
