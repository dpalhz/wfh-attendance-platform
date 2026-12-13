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

function zonedDate(instant?: Date) {
  const parts = calendar.formatToParts(instant);
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

export function todayInAttendanceZone() {
  return zonedDate();
}

export function tomorrowInAttendanceZone() {
  const date = new Date(`${todayInAttendanceZone()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function formatAttendanceDate(date: string) {
  return dateLabel.format(new Date(`${date}T00:00:00Z`));
}

export function formatAttendanceTime(timestamp: string) {
  return timeLabel.format(new Date(timestamp));
}

export function formatAttendanceDateTime(timestamp: string) {
  return `${formatAttendanceDate(zonedDate(new Date(timestamp)))} · ${formatAttendanceTime(timestamp)}`;
}

export function attendanceTimeZoneLabel() {
  return (
    timeLabel.formatToParts().find((part) => part.type === "timeZoneName")
      ?.value ?? attendanceConfig.timezone
  );
}

const localClock = new Intl.DateTimeFormat("en", {
  timeZone: attendanceConfig.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function toAttendanceTimestamp(date: string, time: string): string {
  const wallTime = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wallTime)) throw new RangeError("Invalid date or time.");
  let candidate = wallTime;
  for (let attempt = 0; attempt < 3; attempt++) {
    const local = Object.fromEntries(
      localClock
        .formatToParts(candidate)
        .map(({ type, value }) => [type, value]),
    );
    const asUtc = Date.parse(
      `${local.year}-${local.month}-${local.day}T${local.hour}:${local.minute}:00Z`,
    );
    if (wallTime === asUtc) return new Date(candidate).toISOString();
    candidate += wallTime - asUtc;
  }
  throw new RangeError("The local time is unavailable.");
}
