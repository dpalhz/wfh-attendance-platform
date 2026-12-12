import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Pencil,
  Plus,
  Search,
  UserRoundMinus,
  UsersRound,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../api/http";
import { useAuth } from "../auth/session";
import { ErrorNotice, Spinner } from "../ui/components";
import {
  CredentialsDialog,
  EmployeeActionDialog,
  EmployeeFormDialog,
} from "./employee-dialogs";
import type {
  Credentials,
  Employee,
  EmployeeList,
  EmployeeStatus,
} from "./types";

type Dialog =
  | { type: "create" }
  | { type: "edit" | "delete" | "reset"; employee: Employee }
  | { type: "credentials"; credentials: Credentials };

interface Filters {
  page: number;
  search: string;
  status: EmployeeStatus | "";
}

const initialFilters: Filters = { page: 1, search: "", status: "" };

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");
}

export function StatusBadge({ status }: { status: EmployeeStatus }) {
  return (
    <span
      className={`status-badge ${status === "ACTIVE" ? "status-active" : "status-inactive"}`}
    >
      <span className="status-dot" aria-hidden="true" />
      {status === "ACTIVE" ? "Aktif" : "Nonaktif"}
    </span>
  );
}

export function EmployeesPage() {
  const { request } = useAuth();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [searchInput, setSearchInput] = useState("");
  const [dialog, setDialog] = useState<Dialog>();
  const [feedback, setFeedback] = useState<string>();

  const list = useQuery({
    queryKey: ["employees", filters],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ page: String(filters.page) });
      if (filters.search) query.set("search", filters.search);
      if (filters.status) query.set("status", filters.status);
      return request<EmployeeList>(`/employees?${query.toString()}`, {
        signal,
      });
    },
    placeholderData: keepPreviousData,
  });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters((current) => ({
      ...current,
      search: searchInput.trim(),
      page: 1,
    }));
  }

  function clearSearch() {
    setSearchInput("");
    setFilters((current) => ({ ...current, search: "", page: 1 }));
  }

  function complete(
    action: "create" | "edit" | "delete" | "reset",
    credentials?: Credentials,
  ) {
    if (
      action === "delete" &&
      filters.page > 1 &&
      list.data?.data.length === 1
    ) {
      setFilters((current) => ({ ...current, page: current.page - 1 }));
    }
    if (action !== "reset")
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
    if (action === "edit") setFeedback("Data karyawan berhasil diperbarui.");
    if (action === "delete") setFeedback("Karyawan berhasil dinonaktifkan.");
    setDialog(credentials ? { type: "credentials", credentials } : undefined);
  }

  function open(next: Dialog) {
    setFeedback(undefined);
    setDialog(next);
  }

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const filtered = Boolean(filters.search || filters.status);
  const title = filtered ? "Hasil pencarian" : "Daftar karyawan";

  return (
    <div className="page directory-page">
      <div className="page-heading">
        <div className="section-heading">
          <h1>Karyawan</h1>
          <p>Kelola profil karyawan dan akses akun absensi.</p>
        </div>
        <button
          className="button button-primary"
          type="button"
          onClick={() => open({ type: "create" })}
        >
          <Plus size={19} aria-hidden="true" /> Tambah karyawan
        </button>
      </div>
      {feedback && (
        <p className="notice notice-success" role="status">
          {feedback}
        </p>
      )}
      <section
        className="panel employee-panel"
        aria-labelledby="directory-title"
      >
        <div className="directory-toolbar">
          <div className="directory-heading">
            <h2 id="directory-title">{title}</h2>
            {meta && (
              <span className="directory-count">
                {meta.totalItems} karyawan
              </span>
            )}
          </div>
          <div className="directory-filters">
            <form className="search-form" onSubmit={search}>
              <div className="search-input">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Cari karyawan"
                  placeholder="Cari nama, NIK, atau email"
                  value={searchInput}
                  maxLength={254}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
                {searchInput && (
                  <button
                    className="icon-button clear-search"
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={clearSearch}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <button className="button button-secondary" type="submit">
                Cari
              </button>
            </form>
            <div className="status-filter">
              <select
                aria-label="Filter status"
                value={filters.status}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    page: 1,
                    status: event.target.value as Filters["status"],
                  }))
                }
              >
                <option value="">Semua status</option>
                <option value="ACTIVE">Aktif</option>
                <option value="INACTIVE">Nonaktif</option>
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>
        </div>
        {list.isPending ? (
          <Spinner label="Memuat daftar karyawan…" />
        ) : list.isError ? (
          <div className="directory-state">
            <ErrorNotice>
              {errorMessage(list.error, "Daftar karyawan gagal dimuat.")}
            </ErrorNotice>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void list.refetch()}
            >
              Coba lagi
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="directory-state directory-empty">
            <span className="feature-icon" aria-hidden="true">
              <UsersRound size={24} />
            </span>
            <h3>{filtered ? "Tidak ada hasil" : "Belum ada karyawan"}</h3>
            <p>
              {filtered
                ? "Coba kata kunci atau status lain."
                : "Tambahkan karyawan untuk membuat akun absensi pertama."}
            </p>
            {filtered && (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setFilters(initialFilters);
                }}
              >
                Hapus filter
              </button>
            )}
          </div>
        ) : (
          <div className="table-scroll" aria-busy={list.isFetching}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Nama karyawan</th>
                  <th scope="col">NIK</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="action-cell">
                    Tindakan
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.employeeId}>
                    <th scope="row">
                      <div className="employee-identity">
                        <span className="avatar" aria-hidden="true">
                          {initials(row.fullName)}
                        </span>
                        <div>
                          <span className="employee-name">{row.fullName}</span>
                          <span className="employee-email">{row.email}</span>
                        </div>
                      </div>
                    </th>
                    <td className="mono employee-number">
                      {row.employeeNumber}
                    </td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="action-cell">
                      <div className="row-actions">
                        <button
                          className="icon-button"
                          title="Edit karyawan"
                          type="button"
                          aria-label={`Edit ${row.fullName}`}
                          onClick={() => open({ type: "edit", employee: row })}
                        >
                          <Pencil size={17} />
                        </button>
                        {row.status === "ACTIVE" && (
                          <button
                            className="icon-button"
                            title="Reset password"
                            type="button"
                            aria-label={`Reset password ${row.fullName}`}
                            onClick={() =>
                              open({ type: "reset", employee: row })
                            }
                          >
                            <KeyRound size={17} />
                          </button>
                        )}
                        <button
                          className="icon-button icon-danger"
                          title="Nonaktifkan karyawan"
                          type="button"
                          aria-label={`Nonaktifkan ${row.fullName}`}
                          onClick={() =>
                            open({ type: "delete", employee: row })
                          }
                        >
                          <UserRoundMinus size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && meta.totalPages > 0 && !list.isError && (
          <footer className="pagination">
            <span>
              Halaman {meta.page} dari {meta.totalPages}
            </span>
            <div>
              <button
                className="button button-secondary"
                type="button"
                aria-label="Halaman sebelumnya"
                disabled={filters.page <= 1 || list.isFetching}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    page: current.page - 1,
                  }))
                }
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="button button-secondary"
                type="button"
                aria-label="Halaman berikutnya"
                disabled={filters.page >= meta.totalPages || list.isFetching}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    page: current.page + 1,
                  }))
                }
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </footer>
        )}
      </section>
      {(dialog?.type === "create" || dialog?.type === "edit") && (
        <EmployeeFormDialog
          employee={dialog.type === "edit" ? dialog.employee : undefined}
          onClose={() => setDialog(undefined)}
          onSaved={(credentials) => complete(dialog.type, credentials)}
        />
      )}
      {(dialog?.type === "delete" || dialog?.type === "reset") && (
        <EmployeeActionDialog
          action={dialog.type}
          employee={dialog.employee}
          onClose={() => setDialog(undefined)}
          onDone={(credentials) => complete(dialog.type, credentials)}
        />
      )}
      {dialog?.type === "credentials" && (
        <CredentialsDialog
          credentials={dialog.credentials}
          onClose={() => setDialog(undefined)}
        />
      )}
    </div>
  );
}
