import type {
  AttendanceRecord,
  AttendanceStatus,
} from "../attendance/attendance-api";
import type { AuthenticatedApiRequest } from "../auth/session";

export interface DashboardPeriod {
  month: number;
  year: number;
  includeWeekends: boolean;
}

export interface DashboardSummary {
  period: DashboardPeriod & {
    dateFrom: string;
    dateTo: string;
    throughDate: string | null;
    timezone: string;
  };
  kpis: {
    date: string;
    totalActive: number;
    checkedIn: number;
    notCheckedIn: number;
    late: number;
    checkedOut: number;
  } | null;
  attendanceRate: {
    presentEmployeeDays: number;
    eligibleEmployeeDays: number;
    percentage: number | null;
  };
  daily: {
    date: string;
    checkedIn: number;
    checkedOut: number;
    onTime: number;
    late: number;
  }[];
  weekly: { dateFrom: string; dateTo: string; onTime: number; late: number }[];
  distribution: {
    date: string;
    onTime: number;
    late: number;
    unclassified: number;
    notCheckedIn: number;
  } | null;
}

export interface MonitoringRow extends AttendanceRecord {
  employeeId: string;
  employee: {
    employeeId: string;
    employeeNumber: string;
    fullName: string;
  } | null;
}

export interface MonitoringFilters {
  search: string;
  dateFrom: string;
  dateTo: string;
  status: AttendanceStatus | "";
  punctuality: NonNullable<AttendanceRecord["punctuality"]> | "";
}

export function getDashboardSummary(
  request: AuthenticatedApiRequest,
  period: DashboardPeriod,
  date: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    month: String(period.month),
    year: String(period.year),
    includeWeekends: String(period.includeWeekends),
  });
  if (date) query.set("date", date);
  return request<DashboardSummary>(`/dashboard/admin/summary?${query}`, {
    signal,
  });
}

export function listMonitoring(
  request: AuthenticatedApiRequest,
  filters: MonitoringFilters,
  period: { dateFrom: string; dateTo: string },
  page: number,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    includeEmployee: "true",
    page: String(page),
    dateFrom: filters.dateFrom || period.dateFrom,
    dateTo: filters.dateTo || period.dateTo,
  });
  if (filters.search) query.set("search", filters.search);
  if (filters.status) query.set("status", filters.status);
  if (filters.punctuality) query.set("punctuality", filters.punctuality);
  return request<{
    data: MonitoringRow[];
    meta: { page: number; totalPages: number; totalItems: number };
  }>(`/attendance?${query}`, { signal });
}
