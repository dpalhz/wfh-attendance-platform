import { ChartNoAxesColumn } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAttendanceDate } from "../attendance/attendance-format";
import type { DashboardSummary } from "./dashboard-api";

const palette = {
  present: "var(--dashboard-present)",
  onTime: "var(--dashboard-on-time)",
  late: "var(--dashboard-late)",
  unclassified: "var(--dashboard-unclassified)",
  missing: "var(--dashboard-missing)",
};
const number = new Intl.NumberFormat("id-ID");
const axis = { fontSize: 11, fill: "var(--muted)" };
const tooltipStyle = {
  borderRadius: 9,
  borderColor: "var(--edge)",
  fontSize: "0.85rem",
};

function ChartEmpty({ children }: { children: string }) {
  return (
    <div className="dashboard-chart-empty">
      <ChartNoAxesColumn size={23} aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

function Key({
  label,
  color,
  value,
}: {
  label: string;
  color: string;
  value?: number;
}) {
  return (
    <li className="dashboard-chart-key">
      <span
        className="dashboard-swatch"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span>{label}</span>
      {value !== undefined && <strong>{number.format(value)}</strong>}
    </li>
  );
}

export function DashboardCharts({ summary }: { summary: DashboardSummary }) {
  const { daily, weekly, distribution } = summary;
  const dayNumber = (date: string) => String(Number(date.slice(-2)));
  const weekLabels = weekly.map((week) => ({
    ...week,
    label:
      week.dateFrom === week.dateTo
        ? dayNumber(week.dateFrom)
        : `${dayNumber(week.dateFrom)}–${dayNumber(week.dateTo)}`,
  }));
  const slices = distribution
    ? [
        {
          label: "Tepat waktu",
          value: distribution.onTime,
          fill: palette.onTime,
        },
        { label: "Terlambat", value: distribution.late, fill: palette.late },
        {
          label: "Belum check-in",
          value: distribution.notCheckedIn,
          fill: palette.missing,
        },
        ...(distribution.unclassified
          ? [
              {
                label: "Waktu belum dinilai",
                value: distribution.unclassified,
                fill: palette.unclassified,
              },
            ]
          : []),
      ]
    : [];
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return (
    <div className="dashboard-charts">
      <section
        className="panel dashboard-chart dashboard-trend"
        aria-labelledby="dashboard-trend"
      >
        <h3 id="dashboard-trend">Tren harian</h3>
        <ul className="dashboard-chart-legend">
          <Key label="Check-in" color={palette.present} />
          <Key label="Terlambat" color={palette.late} />
        </ul>
        {daily.some((day) => day.checkedIn > 0) ? (
          <ResponsiveContainer width="100%" height={218} minWidth={0}>
            <LineChart
              data={daily}
              margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--edge)"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="date"
                tickFormatter={dayNumber}
                tick={axis}
                tickLine={false}
                axisLine={false}
                minTickGap={17}
              />
              <YAxis
                width={34}
                tick={axis}
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={(date) => formatAttendanceDate(String(date))}
              />
              <Line
                type="linear"
                dataKey="checkedIn"
                name="Check-in"
                stroke={palette.present}
                strokeWidth={2.5}
                dot={daily.length === 1 ? { r: 4 } : false}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="late"
                name="Terlambat"
                stroke={palette.late}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={daily.length === 1 ? { r: 4 } : false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <ChartEmpty>Belum ada check-in pada periode ini.</ChartEmpty>
        )}
      </section>

      <section
        className="panel dashboard-chart"
        aria-labelledby="dashboard-weekly"
      >
        <h3 id="dashboard-weekly">Ketepatan mingguan</h3>
        <ul className="dashboard-chart-legend">
          <Key label="Tepat waktu" color={palette.onTime} />
          <Key label="Terlambat" color={palette.late} />
        </ul>
        {weekly.some((week) => week.onTime + week.late > 0) ? (
          <ResponsiveContainer width="100%" height={218} minWidth={0}>
            <BarChart
              data={weekLabels}
              margin={{ top: 12, right: 4, bottom: 4, left: 0 }}
              maxBarSize={24}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--edge)"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="label"
                tick={axis}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                width={30}
                tick={axis}
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: "var(--soft)" }}
                labelFormatter={(label) => `Tanggal ${label}`}
              />
              <Bar
                dataKey="onTime"
                stackId="weekly"
                name="Tepat waktu"
                fill={palette.onTime}
                isAnimationActive={false}
              />
              <Bar
                dataKey="late"
                stackId="weekly"
                name="Terlambat"
                fill={palette.late}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ChartEmpty>Belum ada data ketepatan waktu.</ChartEmpty>
        )}
      </section>

      <section
        className="panel dashboard-chart dashboard-distribution"
        aria-labelledby="dashboard-distribution"
      >
        <h3 id="dashboard-distribution">Distribusi check-in</h3>
        {total ? (
          <>
            <div className="dashboard-donut">
              <ResponsiveContainer width="100%" height={151} minWidth={0}>
                <PieChart>
                  <Pie
                    data={slices.filter((slice) => slice.value)}
                    dataKey="value"
                    nameKey="label"
                    startAngle={90}
                    endAngle={-270}
                    innerRadius={43}
                    outerRadius={65}
                    stroke="var(--paper)"
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <span className="dashboard-donut-total" aria-hidden="true">
                {number.format(total)}
              </span>
            </div>
            <ul className="dashboard-distribution-legend">
              {slices.map((slice) => (
                <Key
                  key={slice.label}
                  label={slice.label}
                  value={slice.value}
                  color={slice.fill}
                />
              ))}
            </ul>
          </>
        ) : (
          <ChartEmpty>Tidak ada karyawan aktif pada tanggal ini.</ChartEmpty>
        )}
      </section>
    </div>
  );
}
