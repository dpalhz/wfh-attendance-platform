import { useQuery } from "@tanstack/react-query";
import { Camera, ClipboardList, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../api/http";
import {
  attendanceStatusLabels,
  punctualityLabels,
  type CheckpointKind,
} from "../attendance/attendance-api";
import {
  formatAttendanceDate,
  formatAttendanceTime,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import {
  ErrorNotice,
  Field,
  Pagination,
  Spinner,
  StatusSelect,
} from "../ui/components";
import {
  AttendancePhotoDialog,
  photoLabels,
  type PhotoTarget,
} from "./attendance-photo";
import {
  listMonitoring,
  type MonitoringFilters,
  type MonitoringRow,
} from "./dashboard-api";

const emptyFilters: MonitoringFilters = {
  search: "",
  dateFrom: "",
  dateTo: "",
  status: "",
  punctuality: "",
};
const hasFilters = (filters: MonitoringFilters) =>
  Object.values(filters).some(Boolean);
const checkpointKinds = ["CHECK_IN", "CHECK_OUT"] as const;
const number = new Intl.NumberFormat("id-ID");

function MonitoringFilterForm({
  dateFrom,
  dateTo,
  onApply,
}: {
  dateFrom: string;
  dateTo: string;
  onApply: (filters: MonitoringFilters) => void;
}) {
  const [draft, setDraft] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [dateError, setDateError] = useState<string>();

  function apply(event: FormEvent) {
    event.preventDefault();
    const from = draft.dateFrom || dateFrom;
    const to = draft.dateTo || dateTo;
    if (from < dateFrom || to > dateTo || from > to) {
      setDateError(
        "Pilih rentang tanggal yang berurutan dalam periode dashboard.",
      );
      return;
    }
    setDateError(undefined);
    const next = { ...draft, search: draft.search.trim() };
    setApplied(next);
    onApply(next);
  }

  function reset() {
    setDateError(undefined);
    setDraft(emptyFilters);
    setApplied(emptyFilters);
    onApply(emptyFilters);
  }

  return (
    <form
      className="monitoring-filters"
      aria-label="Filter tabel absensi"
      onSubmit={apply}
      noValidate
    >
      <Field id="monitoring-search" label="Cari karyawan">
        <span className="search-input monitoring-search">
          <Search size={16} aria-hidden="true" />
          <input
            id="monitoring-search"
            type="search"
            placeholder="Nama atau NIK"
            value={draft.search}
            maxLength={254}
            onChange={(event) =>
              setDraft({ ...draft, search: event.target.value })
            }
          />
        </span>
      </Field>
      <Field id="monitoring-from" label="Dari tanggal">
        <input
          id="monitoring-from"
          type="date"
          value={draft.dateFrom}
          min={dateFrom}
          max={dateTo}
          onChange={(event) => {
            setDateError(undefined);
            setDraft({ ...draft, dateFrom: event.target.value });
          }}
        />
      </Field>
      <Field id="monitoring-to" label="Sampai tanggal">
        <input
          id="monitoring-to"
          type="date"
          value={draft.dateTo}
          min={dateFrom}
          max={dateTo}
          aria-invalid={Boolean(dateError)}
          aria-describedby={dateError ? "monitoring-date-error" : undefined}
          onChange={(event) => {
            setDateError(undefined);
            setDraft({ ...draft, dateTo: event.target.value });
          }}
        />
      </Field>
      <Field id="monitoring-status" label="Status absensi">
        <StatusSelect
          id="monitoring-status"
          value={draft.status}
          onChange={(event) =>
            setDraft({
              ...draft,
              status: event.target.value as MonitoringFilters["status"],
            })
          }
        >
          <option value="">Semua status</option>
          {Object.entries(attendanceStatusLabels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </StatusSelect>
      </Field>
      <Field id="monitoring-punctuality" label="Ketepatan waktu">
        <StatusSelect
          id="monitoring-punctuality"
          value={draft.punctuality}
          onChange={(event) =>
            setDraft({
              ...draft,
              punctuality: event.target
                .value as MonitoringFilters["punctuality"],
            })
          }
        >
          <option value="">Semua</option>
          {Object.entries(punctualityLabels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </StatusSelect>
      </Field>
      <div className="monitoring-filter-actions">
        <button className="button button-secondary" type="submit">
          Terapkan filter
        </button>
        {(hasFilters(draft) || hasFilters(applied)) && (
          <button
            className="button button-secondary"
            type="button"
            onClick={reset}
          >
            Reset
          </button>
        )}
      </div>
      {dateError && (
        <p
          id="monitoring-date-error"
          className="field-error monitoring-date-error"
          role="alert"
        >
          {dateError}
        </p>
      )}
    </form>
  );
}

function CheckpointTime({ value }: { value: string | null }) {
  return value ? (
    <time dateTime={value}>{formatAttendanceTime(value)}</time>
  ) : (
    <span className="history-missing">—</span>
  );
}

function AttendanceRow({
  row,
  onPhoto,
}: {
  row: MonitoringRow;
  onPhoto: (kind: CheckpointKind) => void;
}) {
  const status = row.checkInAt
    ? row.checkOutAt
      ? "COMPLETE"
      : "CHECK_IN_ONLY"
    : row.checkOutAt
      ? "CHECK_OUT_ONLY"
      : null;
  const photoKinds = checkpointKinds.filter((kind) =>
    kind === "CHECK_IN" ? row.checkInFileId : row.checkOutFileId,
  );
  return (
    <tr>
      <th scope="row" className="monitoring-person">
        <span>{row.employee?.fullName ?? "Karyawan"}</span>
        <small>{row.employee?.employeeNumber ?? row.employeeId}</small>
      </th>
      <td data-label="Tanggal">
        <time dateTime={row.attendanceDate}>
          {formatAttendanceDate(row.attendanceDate)}
        </time>
      </td>
      <td data-label="Check-in">
        <CheckpointTime value={row.checkInAt} />
      </td>
      <td data-label="Check-out">
        <CheckpointTime value={row.checkOutAt} />
      </td>
      <td data-label="Status absensi">
        <span
          className={`status-badge${status === "COMPLETE" ? " status-active" : ""}`}
        >
          {status ? attendanceStatusLabels[status] : "Belum tercatat"}
        </span>
      </td>
      <td data-label="Ketepatan waktu">
        {row.punctuality ? (
          <span
            className={`status-badge ${row.punctuality === "ON_TIME" ? "status-active" : "monitoring-late"}`}
          >
            {punctualityLabels[row.punctuality]}
          </span>
        ) : (
          <span className="history-missing">—</span>
        )}
      </td>
      <td className="monitoring-photos" data-label="Foto">
        {photoKinds.length ? (
          photoKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              className="button button-secondary"
              aria-label={photoLabels[kind]}
              onClick={() => onPhoto(kind)}
            >
              <Camera size={15} aria-hidden="true" />{" "}
              {kind === "CHECK_IN" ? "Check-in" : "Check-out"}
            </button>
          ))
        ) : (
          <span className="history-missing">—</span>
        )}
      </td>
    </tr>
  );
}

export function MonitoringPanel({
  dateFrom,
  dateTo,
}: {
  dateFrom: string;
  dateTo: string;
}) {
  const { request } = useAuth();
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [photo, setPhoto] = useState<PhotoTarget>();
  const list = useQuery({
    queryKey: ["attendance", "monitoring", dateFrom, dateTo, filters, page],
    queryFn: ({ signal }) =>
      listMonitoring(request, filters, { dateFrom, dateTo }, page, signal),
    placeholderData: (previous, query) =>
      query?.queryKey[4] === filters ? previous : undefined,
  });
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  return (
    <section
      className="panel monitoring-panel"
      aria-labelledby="monitoring-title"
    >
      <div className="directory-toolbar">
        <div className="directory-heading">
          <h2 id="monitoring-title">Monitoring absensi</h2>
          {meta && (
            <span className="directory-count">
              {number.format(meta.totalItems)} catatan
            </span>
          )}
        </div>
        <MonitoringFilterForm
          dateFrom={dateFrom}
          dateTo={dateTo}
          onApply={(next) => {
            setFilters(next);
            setPage(1);
          }}
        />
      </div>
      {list.isPending ? (
        <Spinner label="Memuat tabel absensi…" />
      ) : list.isError ? (
        <div className="directory-state">
          <ErrorNotice>
            {errorMessage(list.error, "Tabel absensi gagal dimuat.")}
          </ErrorNotice>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void list.refetch()}
          >
            Muat ulang tabel
          </button>
        </div>
      ) : !rows.length ? (
        <div className="directory-state directory-empty">
          <span className="feature-icon" aria-hidden="true">
            <ClipboardList size={23} />
          </span>
          <h3>
            {hasFilters(filters)
              ? "Tidak ada hasil"
              : "Belum ada catatan absensi"}
          </h3>
          <p>
            {hasFilters(filters)
              ? "Coba ubah pencarian atau filter tabel."
              : "Catatan absensi untuk periode ini akan muncul di sini."}
          </p>
        </div>
      ) : (
        <div aria-busy={list.isFetching}>
          <table
            className="monitoring-table"
            aria-label="Monitoring absensi karyawan"
          >
            <thead>
              <tr>
                <th scope="col">Karyawan</th>
                <th scope="col">Tanggal</th>
                <th scope="col">Check-in</th>
                <th scope="col">Check-out</th>
                <th scope="col">Status</th>
                <th scope="col">Ketepatan</th>
                <th scope="col">Foto</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <AttendanceRow
                  key={row.attendanceId}
                  row={row}
                  onPhoto={(kind) => setPhoto({ row, kind })}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta && !list.isError && (
        <Pagination
          page={meta.page}
          totalPages={meta.totalPages}
          busy={list.isFetching}
          onPageChange={setPage}
        />
      )}
      {photo && (
        <AttendancePhotoDialog
          target={photo}
          onClose={() => setPhoto(undefined)}
        />
      )}
    </section>
  );
}
