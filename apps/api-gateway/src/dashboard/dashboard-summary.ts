import type { DailyAttendanceCounts__Output } from "@wfh/contracts/generated/attendance/v1/DailyAttendanceCounts";
import type { EmployeeEligibilityWindow__Output } from "@wfh/contracts/generated/common/v1/EmployeeEligibilityWindow";

export interface DashboardPeriod {
  month: number;
  year: number;
  dateFrom: string;
  dateTo: string;
  throughDate: string | null;
  timezone: string;
  includeWeekends: boolean;
}

const dayOfMonth = (date: string) => Number(date.slice(-2));

export function dashboardSummary(
  period: DashboardPeriod,
  selectedDate: string | null,
  rateWeekdays: readonly number[],
  windows: readonly EmployeeEligibilityWindow__Output[],
  counts: readonly DailyAttendanceCounts__Output[],
) {
  const countsByDate = new Map(counts.map((row) => [row.date, row]));
  // Index 32 is the boundary immediately after the longest month.
  const eligibilityChanges = Array<number>(33).fill(0);
  for (const { firstDay, lastDay } of windows) {
    eligibilityChanges[dayOfMonth(firstDay)]++;
    eligibilityChanges[dayOfMonth(lastDay) + 1]--;
  }

  let eligible = 0;
  let presentEmployeeDays = 0;
  let eligibleEmployeeDays = 0;
  let kpis: {
    date: string;
    totalActive: number;
    checkedIn: number;
    notCheckedIn: number;
    late: number;
    checkedOut: number;
  } | null = null;
  let distribution: {
    date: string;
    onTime: number;
    late: number;
    unclassified: number;
    notCheckedIn: number;
  } | null = null;
  const daily: {
    date: string;
    checkedIn: number;
    checkedOut: number;
    onTime: number;
    late: number;
  }[] = [];
  const weekly: {
    dateFrom: string;
    dateTo: string;
    onTime: number;
    late: number;
  }[] = [];
  const lastDay = period.throughDate ? dayOfMonth(period.throughDate) : 0;

  for (let day = 1; day <= lastDay; day++) {
    const utc = new Date(Date.UTC(period.year, period.month - 1, day));
    const date = utc.toISOString().slice(0, 10);
    const weekday = utc.getUTCDay() || 7;
    const row = countsByDate.get(date);
    const checkedIn = row?.checkedIn ?? 0;
    const checkedOut = row?.checkedOut ?? 0;
    const onTime = row?.onTime ?? 0;
    const late = row?.late ?? 0;
    const eligibleCheckedIn = row?.eligibleCheckedIn ?? 0;

    daily.push({ date, checkedIn, checkedOut, onTime, late });
    if (weekday === 1 || weekly.length === 0) {
      weekly.push({ dateFrom: date, dateTo: date, onTime: 0, late: 0 });
    }
    const week = weekly[weekly.length - 1];
    week.dateTo = date;
    week.onTime += onTime;
    week.late += late;

    eligible += eligibilityChanges[day];
    if (period.includeWeekends || rateWeekdays.includes(weekday)) {
      eligibleEmployeeDays += eligible;
      presentEmployeeDays += eligibleCheckedIn;
    }
    if (date === selectedDate) {
      const eligibleLate = row?.eligibleLate ?? 0;
      const eligibleOnTime = row?.eligibleOnTime ?? 0;
      const notCheckedIn = eligible - eligibleCheckedIn;
      kpis = {
        date,
        totalActive: eligible,
        checkedIn: eligibleCheckedIn,
        notCheckedIn,
        late: eligibleLate,
        checkedOut: row?.eligibleCheckedOut ?? 0,
      };
      distribution = {
        date,
        onTime: eligibleOnTime,
        late: eligibleLate,
        unclassified: eligibleCheckedIn - eligibleOnTime - eligibleLate,
        notCheckedIn,
      };
    }
  }

  return {
    period,
    kpis,
    attendanceRate: {
      presentEmployeeDays,
      eligibleEmployeeDays,
      percentage: eligibleEmployeeDays
        ? Math.round((presentEmployeeDays / eligibleEmployeeDays) * 10_000) /
          100
        : null,
    },
    daily,
    weekly,
    distribution,
  };
}
