import {
  keepPreviousData,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../api/http";
import {
  formatAttendanceDate,
  formatAttendanceDateTime,
  formatAttendanceTime,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import type { Employee } from "../employees/types";
import { ErrorNotice, Pagination, Spinner } from "../ui/components";
import {
  DateStatusFilterForm,
  type DateStatusFilters,
} from "../ui/date-status-filters";
import {
  correctionStatusLabels,
  listCorrections,
  type Correction,
  type CorrectionStatus,
} from "./correction-api";
import { CorrectionBadge, CorrectionDetail } from "./correction-detail";
import { CorrectionForm } from "./correction-form";
import "./corrections.css";

const employeeFilters: DateStatusFilters<CorrectionStatus> = {
  dateFrom: "",
  dateTo: "",
  status: "",
};
const adminFilters: DateStatusFilters<CorrectionStatus> = {
  ...employeeFilters,
  status: "PENDING",
};

function CorrectionRow({
  row,
  admin,
  employee,
  onOpen,
}: {
  row: Correction;
  admin: boolean;
  employee?: Employee;
  onOpen: () => void;
}) {
  return (
    <tr>
      <th scope="row">
        <time dateTime={row.attendanceDate}>
          {formatAttendanceDate(row.attendanceDate)}
        </time>
      </th>
      {admin && (
        <td className="correction-person" data-label="Karyawan">
          <strong>{employee?.fullName ?? "Karyawan"}</strong>
          <span>{employee?.employeeNumber ?? row.employeeId}</span>
        </td>
      )}
      <td data-label="Usulan jam">
        <div className="correction-row-times">
          <span>Check-in</span>
          {row.requestedCheckInAt ? (
            <time dateTime={row.requestedCheckInAt}>
              {formatAttendanceTime(row.requestedCheckInAt)}
            </time>
          ) : (
            <span>—</span>
          )}
          <span>Check-out</span>
          {row.requestedCheckOutAt ? (
            <time dateTime={row.requestedCheckOutAt}>
              {formatAttendanceTime(row.requestedCheckOutAt)}
            </time>
          ) : (
            <span>—</span>
          )}
        </div>
      </td>
      <td className="correction-submitted" data-label="Diajukan">
        <time dateTime={row.createdAt}>
          {formatAttendanceDateTime(row.createdAt)}
        </time>
      </td>
      <td className="correction-row-status">
        <CorrectionBadge status={row.status} />
      </td>
      <td className="correction-row-action">
        <button
          type="button"
          className="button button-secondary"
          onClick={onOpen}
        >
          {admin && row.status === "PENDING" ? "Review" : "Detail"}{" "}
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
}

export function CorrectionsPage({ admin }: { admin: boolean }) {
  const { request } = useAuth();
  const queryClient = useQueryClient();
  const defaults = admin ? adminFilters : employeeFilters;
  const [filters, setFilters] = useState(defaults);
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [selected, setSelected] = useState<Correction>();
  const [notice, setNotice] = useState<string>();
  const list = useQuery({
    queryKey: ["corrections", admin ? "all" : "me", filters, page],
    queryFn: ({ signal }) =>
      listCorrections(request, admin, { page, ...filters }, signal),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const employeeIds = admin
    ? [...new Set(rows.map((row) => row.employeeId))]
    : [];
  const employees = useQueries({
    queries: employeeIds.map((id) => ({
      queryKey: ["employees", "identity", id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        request<Employee>(`/employees/${id}`, { signal }),
      staleTime: 30_000,
    })),
  });
  const employeeById = new Map(
    employeeIds.map((id, index) => [id, employees[index].data]),
  );

  function refreshCorrections() {
    void queryClient.invalidateQueries({ queryKey: ["corrections"] });
  }

  function stepBackWhenRowLeaves() {
    if (page > 1 && rows.length === 1) setPage(page - 1);
  }

  function saved() {
    setFormOpen(false);
    setPage(1);
    setNotice("Pengajuan koreksi berhasil dikirim.");
    refreshCorrections();
  }

  function decided(row: Correction) {
    if (filters.status && filters.status !== row.status)
      stepBackWhenRowLeaves();
    setSelected(undefined);
    setNotice(`Pengajuan ${correctionStatusLabels[row.status].toLowerCase()}.`);
    refreshCorrections();
    if (row.status === "APPROVED")
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
  }

  const pendingQueue =
    admin &&
    filters.status === "PENDING" &&
    !filters.dateFrom &&
    !filters.dateTo;
  const filtered = Boolean(
    filters.status || filters.dateFrom || filters.dateTo,
  );
  return (
    <div className="page corrections-page">
      <header className="page-heading">
        <div className="section-heading">
          <h1>{admin ? "Review koreksi" : "Koreksi absensi"}</h1>
        </div>
        {!admin && (
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              setNotice(undefined);
              setFormOpen(true);
            }}
          >
            <Plus size={19} aria-hidden="true" /> Ajukan koreksi
          </button>
        )}
      </header>
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      <section
        className="panel correction-list"
        aria-labelledby="corrections-title"
      >
        <div className="history-toolbar">
          <div className="directory-heading">
            <h2 id="corrections-title">
              {admin ? "Antrean pengajuan" : "Riwayat pengajuan"}
            </h2>
            {meta && (
              <span className="directory-count">
                {meta.totalItems} pengajuan
              </span>
            )}
          </div>
          <DateStatusFilterForm
            prefix="correction-filter"
            applied={filters}
            defaults={defaults}
            labels={correctionStatusLabels}
            fromLabel="Diajukan dari"
            toLabel="Diajukan sampai"
            onApply={(next) => {
              setFilters(next);
              setPage(1);
            }}
          />
        </div>
        {list.isPending ? (
          <Spinner label="Memuat pengajuan koreksi…" />
        ) : list.isError ? (
          <div className="directory-state">
            <ErrorNotice>
              {errorMessage(list.error, "Daftar koreksi gagal dimuat.")}
            </ErrorNotice>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void list.refetch()}
            >
              Coba lagi
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="directory-state directory-empty">
            <span className="feature-icon" aria-hidden="true">
              <ClipboardList size={23} />
            </span>
            <h3>
              {pendingQueue
                ? "Belum ada pengajuan menunggu review"
                : filtered
                  ? "Tidak ada hasil"
                  : "Belum ada pengajuan koreksi"}
            </h3>
            {filtered && !pendingQueue && (
              <p>Coba ubah tanggal pengajuan atau status.</p>
            )}
            {!filtered && !admin && (
              <p>
                Ajukan koreksi jika jam check-in atau check-out perlu
                diperbaiki.
              </p>
            )}
          </div>
        ) : (
          <div aria-busy={list.isFetching}>
            <table
              className="corrections-table"
              aria-label={admin ? "Antrean koreksi" : "Riwayat koreksi saya"}
            >
              <thead>
                <tr>
                  <th scope="col">Tanggal absensi</th>
                  {admin && <th scope="col">Karyawan</th>}
                  <th scope="col">Usulan jam</th>
                  <th scope="col">Diajukan</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="correction-action-heading">Tindakan</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <CorrectionRow
                    key={row.correctionId}
                    row={row}
                    admin={admin}
                    employee={employeeById.get(row.employeeId)}
                    onOpen={() => {
                      setNotice(undefined);
                      setSelected(row);
                    }}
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
      </section>
      {formOpen && (
        <CorrectionForm onClose={() => setFormOpen(false)} onSaved={saved} />
      )}
      {selected && (
        <CorrectionDetail
          correction={selected}
          admin={admin}
          employeeName={employeeById.get(selected.employeeId)?.fullName}
          onClose={() => setSelected(undefined)}
          onSaved={decided}
          onConflict={() => {
            if (filters.status === "PENDING") stepBackWhenRowLeaves();
            refreshCorrections();
          }}
        />
      )}
    </div>
  );
}
