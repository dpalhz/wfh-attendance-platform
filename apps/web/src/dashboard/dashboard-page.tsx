import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CirclePercent,
  Clock3,
  LogIn,
  LogOut,
  Users,
  UserRoundX,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../api/http";
import {
  formatAttendanceDate,
  todayInAttendanceZone,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import { ErrorNotice, Field, Spinner, StatusSelect } from "../ui/components";
import {
  getDashboardSummary,
  type DashboardPeriod,
  type DashboardSummary,
} from "./dashboard-api";
import { DashboardCharts } from "./dashboard-charts";
import { MonitoringPanel } from "./monitoring-panel";
import "./dashboard.css";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const monthName = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  timeZone: "UTC",
});
const months = Array.from({ length: 12 }, (_, i) =>
  monthName.format(new Date(Date.UTC(2024, i, 1))),
);
const metrics = [
  { field: "totalActive", label: "Karyawan aktif", Icon: Users },
  { field: "checkedIn", label: "Sudah check-in", Icon: LogIn },
  { field: "notCheckedIn", label: "Belum check-in", Icon: UserRoundX },
  { field: "late", label: "Terlambat", Icon: Clock3 },
  { field: "checkedOut", label: "Sudah check-out", Icon: LogOut },
] as const;

function currentPeriod(): DashboardPeriod {
  const [year, month] = todayInAttendanceZone().split("-").map(Number);
  return { year, month, includeWeekends: false };
}

function PeriodForm({
  initial,
  onApply,
}: {
  initial: DashboardPeriod;
  onApply: (period: DashboardPeriod) => void;
}) {
  const [month, setMonth] = useState(initial.month);
  const [year, setYear] = useState(String(initial.year));
  const [includeWeekends, setIncludeWeekends] = useState(
    initial.includeWeekends,
  );
  const [error, setError] = useState<string>();

  function apply(event: FormEvent) {
    event.preventDefault();
    if (!/^[1-9]\d{3}$/.test(year)) {
      setError("Masukkan tahun dengan 4 digit.");
      return;
    }
    setError(undefined);
    onApply({ month, year: Number(year), includeWeekends });
  }

  return (
    <form
      className="panel dashboard-period"
      aria-label="Filter periode dashboard"
      onSubmit={apply}
      noValidate
    >
      <Field id="dashboard-month" label="Bulan">
        <StatusSelect
          id="dashboard-month"
          value={month}
          onChange={(event) => setMonth(Number(event.target.value))}
        >
          {months.map((label, i) => (
            <option key={label} value={i + 1}>
              {label}
            </option>
          ))}
        </StatusSelect>
      </Field>
      <Field id="dashboard-year" label="Tahun" error={error}>
        <input
          id="dashboard-year"
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={year}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "dashboard-year-error" : undefined}
          onChange={(event) => {
            setYear(event.target.value);
            setError(undefined);
          }}
        />
      </Field>
      <label className="dashboard-weekends">
        <input
          type="checkbox"
          checked={includeWeekends}
          onChange={(event) => setIncludeWeekends(event.target.checked)}
        />
        Hitung akhir pekan dalam tingkat kehadiran
      </label>
      <button type="submit" className="button button-primary">
        Terapkan periode
      </button>
    </form>
  );
}

function KpiCards({ summary }: { summary: DashboardSummary }) {
  const { kpis, attendanceRate } = summary;
  return (
    <dl className="dashboard-kpis">
      {metrics.map(({ field, label, Icon }) => (
        <div
          key={field}
          className={`panel dashboard-kpi dashboard-kpi-${field}`}
        >
          <dt>
            <span className="dashboard-metric-icon">
              <Icon size={17} aria-hidden="true" />
            </span>
            {label}
          </dt>
          <dd>{kpis ? number.format(kpis[field]) : "—"}</dd>
        </div>
      ))}
      <div className="panel dashboard-kpi dashboard-kpi-rate">
        <dt>
          <span className="dashboard-metric-icon">
            <CirclePercent size={17} aria-hidden="true" />
          </span>
          Tingkat kehadiran
        </dt>
        <dd>
          {attendanceRate.percentage === null
            ? "N/A"
            : `${number.format(attendanceRate.percentage)}%`}
        </dd>
        <dd className="dashboard-metric-detail">
          {number.format(attendanceRate.presentEmployeeDays)} /{" "}
          {number.format(attendanceRate.eligibleEmployeeDays)} hari-karyawan
        </dd>
      </div>
    </dl>
  );
}

export function DashboardPage() {
  const { request } = useAuth();
  const [period, setPeriod] = useState(currentPeriod);
  const [date, setDate] = useState("");
  const summary = useQuery({
    queryKey: ["dashboard", "summary", period, date],
    queryFn: ({ signal }) => getDashboardSummary(request, period, date, signal),
  });
  const result = summary.data;
  const range = result?.period;
  const today = todayInAttendanceZone();
  const monthStart = `${period.year}-${String(period.month).padStart(2, "0")}-01`;
  const monthEnd = new Date(Date.UTC(period.year, period.month, 0))
    .toISOString()
    .slice(0, 10);
  const lastDay =
    range?.throughDate ??
    (monthStart <= today ? (today < monthEnd ? today : monthEnd) : null);
  const dayOptions = Array.from(
    { length: lastDay ? Number(lastDay.slice(-2)) : 0 },
    (_, i) => `${monthStart.slice(0, 8)}${String(i + 1).padStart(2, "0")}`,
  );

  return (
    <div className="page dashboard-page">
      <header className="section-heading">
        <h1>Dashboard absensi</h1>
      </header>
      <PeriodForm
        initial={period}
        onApply={(next) => {
          if (next.month !== period.month || next.year !== period.year)
            setDate("");
          setPeriod(next);
        }}
      />
      <section
        className="dashboard-overview"
        aria-labelledby="dashboard-summary"
        aria-busy={summary.isFetching}
      >
        <div className="dashboard-section-heading">
          <div className="section-heading">
            <h2 id="dashboard-summary">Ringkasan absensi</h2>
            <p>
              {months[period.month - 1]} {period.year}
              {lastDay && (
                <>
                  {" "}
                  · Data sampai{" "}
                  <time dateTime={lastDay}>
                    {formatAttendanceDate(lastDay)}
                  </time>
                </>
              )}
            </p>
          </div>
          {lastDay && (
            <Field id="dashboard-day" label="Tanggal ringkasan">
              <StatusSelect
                id="dashboard-day"
                value={date || lastDay}
                onChange={(event) => setDate(event.target.value)}
              >
                {dayOptions.map((day) => (
                  <option value={day} key={day}>
                    {formatAttendanceDate(day)}
                  </option>
                ))}
              </StatusSelect>
            </Field>
          )}
        </div>
        {summary.isPending ? (
          <div className="panel dashboard-summary-state">
            <Spinner label="Memuat ringkasan absensi…" />
          </div>
        ) : summary.isError ? (
          <div className="panel directory-state">
            <ErrorNotice>
              {errorMessage(summary.error, "Ringkasan absensi gagal dimuat.")}
            </ErrorNotice>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void summary.refetch()}
            >
              Muat ulang ringkasan
            </button>
          </div>
        ) : (
          result &&
          (result.period.throughDate ? (
            <>
              <KpiCards summary={result} />
              <DashboardCharts summary={result} />
            </>
          ) : (
            <div className="panel directory-state directory-empty">
              <span className="feature-icon" aria-hidden="true">
                <CalendarDays size={23} />
              </span>
              <h3>Periode belum dimulai</h3>
              <p>Pilih bulan berjalan atau bulan sebelumnya.</p>
            </div>
          ))
        )}
      </section>
      {lastDay && (
        <MonitoringPanel
          key={monthStart}
          dateFrom={monthStart}
          dateTo={lastDay}
        />
      )}
    </div>
  );
}
