import { useQuery } from "@tanstack/react-query";
import { errorMessage } from "../api/http";
import { useAuth } from "../auth/session";
import { ErrorNotice, Spinner } from "../ui/components";
import { initials, StatusBadge } from "./employees-page";
import type { Employee } from "./types";

export function EmployeeProfilePage() {
  const { request } = useAuth();
  const profile = useQuery({
    queryKey: ["employee", "me"],
    queryFn: ({ signal }) => request<Employee>("/employees/me", { signal }),
  });

  return (
    <div className="page narrow-page">
      <div className="section-heading">
        <h1>Profil saya</h1>
        <p>Lihat informasi akun karyawanmu.</p>
      </div>
      <section className="panel profile-panel" aria-label="Informasi karyawan">
        {profile.isPending ? (
          <Spinner label="Memuat profil…" />
        ) : profile.isError ? (
          <div className="directory-state">
            <ErrorNotice>
              {errorMessage(profile.error, "Profil gagal dimuat.")}
            </ErrorNotice>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void profile.refetch()}
            >
              Coba lagi
            </button>
          </div>
        ) : (
          <>
            <div className="profile-heading">
              <span className="avatar avatar-large" aria-hidden="true">
                {initials(profile.data.fullName)}
              </span>
              <div>
                <h2>{profile.data.fullName}</h2>
                <StatusBadge status={profile.data.status} />
              </div>
            </div>
            <dl className="profile-fields">
              <div>
                <dt>NIK</dt>
                <dd className="mono">{profile.data.employeeNumber}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{profile.data.email}</dd>
              </div>
            </dl>
          </>
        )}
      </section>
    </div>
  );
}
