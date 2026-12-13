export const attendanceStatuses = [
  "COMPLETE",
  "CHECK_IN_ONLY",
  "CHECK_OUT_ONLY",
] as const;

export type AttendanceStatus = (typeof attendanceStatuses)[number];

export const punctualities = ["ON_TIME", "LATE"] as const;
export type Punctuality = (typeof punctualities)[number];

export const correctionStatuses = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type CorrectionStatus = (typeof correctionStatuses)[number];
export const correctionTextMaxBytes = 65_535;
export const utcTimestampPattern =
  /^[1-9]\d{3}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/;

export const workScheduleTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
