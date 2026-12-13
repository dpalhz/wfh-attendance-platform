import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../api/http";
import { useAuth } from "../auth/session";
import { ErrorNotice, Pagination, Spinner } from "../ui/components";
import { DateStatusFilterForm } from "../ui/date-status-filters";
import {
  attendanceStatusLabels,
  listMyAttendance,
  type AttendanceRecord,
  type HistoryFilters,
} from "./attendance-api";
import {
  formatAttendanceDate,
  formatAttendanceTime,
} from "./attendance-format";

const emptyFilters: HistoryFilters = { dateFrom: "", dateTo: "", status: "" };

function HistoryTime({ timestamp }: { timestamp: string | null }) {
  return timestamp ? (
    <time dateTime={timestamp}>{formatAttendanceTime(timestamp)}</time>
  ) : (
    <span className="history-missing">Belum tercatat</span>
  );
}

function HistoryRow({ row }: { row: AttendanceRecord }) {
  const complete = Boolean(row.checkInAt && row.checkOutAt);
  const status = complete
    ? "COMPLETE"
    : row.checkInAt
      ? "CHECK_IN_ONLY"
      : row.checkOutAt
        ? "CHECK_OUT_ONLY"
        : undefined;
  return (
    <tr>
      <th scope="row">
        <time dateTime={row.attendanceDate}>
          {formatAttendanceDate(row.attendanceDate)}
        </time>
      </th>
      <td data-label="Check-in">
        <HistoryTime timestamp={row.checkInAt} />
      </td>
      <td data-label="Check-out">
        <HistoryTime timestamp={row.checkOutAt} />
      </td>
      <td className="history-status-cell">
        <span className={`status-badge${complete ? " status-active" : ""}`}>
          <span className="status-dot" aria-hidden="true" />{" "}
          {status ? attendanceStatusLabels[status] : "Belum tercatat"}
        </span>
        {row.punctuality && (
          <span className="history-punctuality">
            {row.punctuality === "LATE" ? "Terlambat" : "Tepat waktu"}
          </span>
        )}
      </td>
    </tr>
  );
}

export function AttendanceHistory() {
  const { request } = useAuth();
  const [filters, setFilters] = useState<HistoryFilters>(emptyFilters);
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: ["attendance", "me", "history", filters, page],
    queryFn: ({ signal }) =>
      listMyAttendance(request, { ...filters, page }, signal),
    placeholderData: keepPreviousData,
  });
  const rows = history.data?.data ?? [];
  const meta = history.data?.meta;
  const filtered = Boolean(
    filters.dateFrom || filters.dateTo || filters.status,
  );

  return (
    <section
      className="panel history-panel"
      aria-labelledby="attendance-history-title"
    >
      <div className="history-toolbar">
        <h2 id="attendance-history-title">Riwayat absensi</h2>
        <DateStatusFilterForm
          prefix="attendance"
          applied={filters}
          defaults={emptyFilters}
          labels={attendanceStatusLabels}
          onApply={(next) => {
            setFilters(next);
            setPage(1);
          }}
        />
      </div>
      {history.isPending ? (
        <Spinner label="Memuat riwayat absensi…" />
      ) : history.isError ? (
        <div className="directory-state">
          <ErrorNotice>
            {errorMessage(history.error, "Riwayat absensi gagal dimuat.")}
          </ErrorNotice>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void history.refetch()}
          >
            Coba lagi
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="directory-state directory-empty">
          <span className="feature-icon" aria-hidden="true">
            <CalendarDays size={24} />
          </span>
          <h3>{filtered ? "Tidak ada hasil" : "Belum ada riwayat absensi"}</h3>
          <p>
            {filtered
              ? "Coba ubah tanggal atau status."
              : "Check-in dan check-out kamu akan muncul di sini."}
          </p>
        </div>
      ) : (
        <div aria-busy={history.isFetching}>
          <table className="history-table" aria-label="Riwayat absensi saya">
            <thead>
              <tr>
                <th scope="col">Tanggal</th>
                <th scope="col">Check-in</th>
                <th scope="col">Check-out</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <HistoryRow key={row.attendanceId} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta && !history.isError && (
        <Pagination
          page={meta.page}
          totalPages={meta.totalPages}
          busy={history.isFetching}
          onPageChange={setPage}
        />
      )}
    </section>
  );
}
