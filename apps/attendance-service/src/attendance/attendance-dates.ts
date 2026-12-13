import { attendanceConfig } from "../config";

const calendar = new Intl.DateTimeFormat("en", {
  timeZone: attendanceConfig.timezone,
  calendar: "iso8601",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function attendanceDay(instant: Date): string {
  const parts = calendar.formatToParts(instant);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function isCalendarDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}

export function utcTimestamp(value: string | null): string | undefined {
  return value === null ? undefined : `${value.replace(" ", "T")}Z`;
}
