import { attendanceConfig } from "./attendance-config";

const calendar = new Intl.DateTimeFormat("en", {
  timeZone: attendanceConfig.timezone,
  calendar: "iso8601",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateLabel = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeZone: "UTC",
});
const timeLabel = new Intl.DateTimeFormat("id-ID", {
  timeZone: attendanceConfig.timezone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
});

export function todayInAttendanceZone() {
  const parts = calendar.formatToParts();
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

export function formatAttendanceDate(date: string) {
  return dateLabel.format(new Date(`${date}T00:00:00Z`));
}

export function formatAttendanceTime(timestamp: string) {
  return timeLabel.format(new Date(timestamp));
}
