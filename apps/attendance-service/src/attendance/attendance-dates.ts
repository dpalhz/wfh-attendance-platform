import { calendarInZone } from "@wfh/runtime";
import { attendanceConfig } from "../config";

export { isCalendarDate } from "@wfh/runtime";
export const attendanceDay = calendarInZone(attendanceConfig.timezone);

export function utcTimestamp(value: string | null): string | undefined {
  return value === null ? undefined : `${value.replace(" ", "T")}Z`;
}
