export function calendarInZone(timeZone: string) {
  const format = new Intl.DateTimeFormat("en", {
    timeZone,
    calendar: "iso8601",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant: Date) => {
    const parts = format.formatToParts(instant);
    const value = (type: string) =>
      parts.find((part) => part.type === type)?.value;
    return `${value("year")}-${value("month")}-${value("day")}`;
  };
}

export function isCalendarDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}

export function isMonthDateRange(from: string, to: string) {
  return (
    isCalendarDate(from) &&
    isCalendarDate(to) &&
    from <= to &&
    from.slice(0, 7) === to.slice(0, 7)
  );
}
