import {
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  LogOut,
  UserRound,
  UsersRound,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import {
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { errorMessage } from "./api/http";
import { AttendancePage } from "./attendance/attendance-page";
import { ChangePasswordPage, LoginPage } from "./auth/auth-pages";
import { destination, useAuth, type SessionUser } from "./auth/session";
import { CorrectionsPage } from "./corrections/corrections-page";
import { EmployeesPage } from "./employees/employees-page";
import { EmployeeProfilePage } from "./employees/profile-page";
import { SchedulePage } from "./schedule/schedule-page";
import { Brand, ErrorNotice, Spinner } from "./ui/components";

const DashboardPage = lazy(() =>
  import("./dashboard/dashboard-page").then(({ DashboardPage }) => ({
    default: DashboardPage,
  })),
);

function RequireSession() {
  const { state } = useAuth();
  const location = useLocation();

  if (state.phase !== "signed-in") return <Navigate to="/login" replace />;
  if (
    state.user.mustChangePassword &&
    location.pathname !== "/change-password"
  ) {
    return <Navigate to="/change-password" replace />;
  }
  return <Outlet />;
}

function RequireRole({ role }: { role: SessionUser["role"] }) {
  const { state } = useAuth();
  if (state.phase !== "signed-in") return <Navigate to="/login" replace />;
  return state.user.role === role ? (
    <Outlet />
  ) : (
    <Navigate to={destination(state.user)} replace />
  );
}

function AppShell() {
  const { state, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (state.phase !== "signed-in") return null;
  const admin = state.user.role === "ADMIN";

  async function logout() {
    setError(undefined);
    setBusy(true);
    try {
      await signOut();
    } catch (failure) {
      setError(errorMessage(failure, "Gagal keluar. Coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Lewati ke konten
      </a>
      <aside className="sidebar" aria-label="Menu aplikasi">
        <Brand />
        <nav className="sidebar-nav" aria-label="Navigasi utama">
          {!state.user.mustChangePassword &&
            (admin ? (
              <>
                <NavLink to="/admin/dashboard" className="nav-link">
                  <LayoutDashboard size={19} aria-hidden="true" /> Dashboard
                </NavLink>
                <NavLink to="/admin/employees" className="nav-link">
                  <UsersRound size={19} aria-hidden="true" /> Karyawan
                </NavLink>
                <NavLink to="/admin/corrections" className="nav-link">
                  <ClipboardCheck size={19} aria-hidden="true" /> Review koreksi
                </NavLink>
                <NavLink to="/admin/schedule" className="nav-link">
                  <CalendarClock size={19} aria-hidden="true" /> Jadwal kerja
                </NavLink>
              </>
            ) : (
              <>
                <NavLink to="/employee/attendance" className="nav-link">
                  <CalendarCheck size={19} aria-hidden="true" /> Absensi
                </NavLink>
                <NavLink to="/employee/corrections" className="nav-link">
                  <ClipboardList size={19} aria-hidden="true" /> Koreksi absensi
                </NavLink>
                <NavLink to="/employee" className="nav-link" end>
                  <UserRound size={19} aria-hidden="true" /> Profil saya
                </NavLink>
              </>
            ))}
          <NavLink to="/change-password" className="nav-link">
            <KeyRound size={18} aria-hidden="true" /> Ganti password
          </NavLink>
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-role">
            {admin ? "Administrator" : "Karyawan"}
          </span>
          <button
            className="nav-link logout-button"
            type="button"
            disabled={busy}
            onClick={() => void logout()}
          >
            <LogOut size={18} aria-hidden="true" />{" "}
            {busy ? "Sedang keluar…" : "Keluar"}
          </button>
        </div>
      </aside>
      <main id="main-content" className="app-content">
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <Outlet />
      </main>
    </div>
  );
}

export function App() {
  const { state, retrySession } = useAuth();

  if (state.phase === "checking") {
    return (
      <main className="centered-view">
        <Spinner label="Memeriksa sesi…" />
      </main>
    );
  }
  if (state.phase === "unavailable") {
    return (
      <main className="centered-view">
        <section className="panel connection-error">
          <Brand />
          <ErrorNotice>
            Sesi belum bisa diperiksa. Periksa koneksi lalu coba lagi.
          </ErrorNotice>
          <button
            className="button button-primary"
            type="button"
            onClick={retrySession}
          >
            Coba lagi
          </button>
        </section>
      </main>
    );
  }
  const home = state.phase === "signed-in" ? destination(state.user) : "/login";

  return (
    <Routes>
      <Route
        path="/login"
        element={
          state.phase === "signed-in" ? (
            <Navigate to={home} replace />
          ) : (
            <LoginPage />
          )
        }
      />
      <Route element={<RequireSession />}>
        <Route element={<AppShell />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route element={<RequireRole role="ADMIN" />}>
            <Route
              path="/admin/dashboard"
              element={
                <Suspense fallback={<Spinner label="Memuat dashboard…" />}>
                  <DashboardPage />
                </Suspense>
              }
            />
            <Route path="/admin/employees" element={<EmployeesPage />} />
            <Route path="/admin/schedule" element={<SchedulePage />} />
            <Route
              path="/admin/corrections"
              element={<CorrectionsPage admin />}
            />
          </Route>
          <Route element={<RequireRole role="EMPLOYEE" />}>
            <Route path="/employee/attendance" element={<AttendancePage />} />
            <Route path="/employee" element={<EmployeeProfilePage />} />
            <Route
              path="/employee/corrections"
              element={<CorrectionsPage admin={false} />}
            />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}
