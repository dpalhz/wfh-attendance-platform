import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Camera,
  ChevronRight,
  Clock3,
  LogIn,
  LogOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { errorMessage } from "../api/http";
import { useAuth } from "../auth/session";
import { useWorkSchedule } from "../schedule/schedule-api";
import { ErrorNotice } from "../ui/components";
import {
  actionLabels,
  listMyAttendance,
  punctualityLabels,
  type AttendanceRecord,
  type CheckpointKind,
} from "./attendance-api";
import {
  attendanceTimeZoneLabel,
  formatAttendanceDate,
  formatAttendanceTime,
  todayInAttendanceZone,
} from "./attendance-format";
import { AttendanceHistory } from "./attendance-history";
import { CameraDialog } from "./camera-dialog";
import "./attendance.css";

function CheckpointCard({
  kind,
  timestamp,
  punctuality,
  waiting,
  onCapture,
}: {
  kind: CheckpointKind;
  timestamp?: string | null;
  punctuality?: AttendanceRecord["punctuality"];
  waiting: boolean;
  onCapture: () => void;
}) {
  const checkIn = kind === "CHECK_IN";
  const Icon = checkIn ? LogIn : LogOut;
  return (
    <div className="checkpoint-card">
      <div className="checkpoint-card-header">
        <span className="feature-icon" aria-hidden="true">
          <Icon size={21} />
        </span>
        <div>
          <h3>{checkIn ? "Check-in pertama" : "Check-out terakhir"}</h3>
          <p className={timestamp ? "checkpoint-time" : "checkpoint-missing"}>
            {waiting ? (
              "Memuat…"
            ) : timestamp ? (
              <time dateTime={timestamp}>
                {formatAttendanceTime(timestamp)}
              </time>
            ) : (
              "Belum tercatat"
            )}
          </p>
          {punctuality && (
            <span
              className={`status-badge${punctuality === "ON_TIME" ? " status-active" : ""}`}
            >
              {punctualityLabels[punctuality]}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        className={`button ${checkIn ? "button-primary" : "button-secondary"} checkpoint-button`}
        onClick={onCapture}
      >
        {actionLabels[kind]}
        <ChevronRight size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

export function AttendancePage() {
  const { request } = useAuth();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayInAttendanceZone);
  const [capture, setCapture] = useState<CheckpointKind>();
  const [notice, setNotice] = useState<string>();
  const schedule = useWorkSchedule(date);
  const today = useQuery({
    queryKey: ["attendance", "me", "today", date],
    queryFn: ({ signal }) =>
      listMyAttendance(
        request,
        { dateFrom: date, dateTo: date, pageSize: 1 },
        signal,
      ),
  });
  const row = today.data?.data[0];

  useEffect(() => {
    const syncDate = () => setDate(todayInAttendanceZone());
    const timer = window.setInterval(syncDate, 30_000);
    window.addEventListener("focus", syncDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncDate);
    };
  }, []);

  function open(kind: CheckpointKind) {
    setNotice(undefined);
    setCapture(kind);
  }

  function recorded(kind: CheckpointKind, result: AttendanceRecord) {
    setCapture(undefined);
    setNotice(`${actionLabels[kind]} berhasil dicatat.`);
    setDate(todayInAttendanceZone());
    queryClient.setQueryData(
      ["attendance", "me", "today", result.attendanceDate],
      {
        data: [result],
        meta: { page: 1, totalPages: 1, totalItems: 1 },
      },
    );
    void queryClient.invalidateQueries({ queryKey: ["attendance", "me"] });
  }

  return (
    <div className="page attendance-page">
      <div className="section-heading">
        <h1>Absensi</h1>
      </div>
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      <section
        className="panel attendance-today"
        aria-labelledby="attendance-today-title"
      >
        <header className="attendance-today-header">
          <h2 id="attendance-today-title">Absensi hari ini</h2>
          <span className="attendance-date">
            <CalendarDays size={17} aria-hidden="true" />
            <time dateTime={date}>{formatAttendanceDate(date)}</time>
          </span>
        </header>
        {schedule.data ? (
          <p className="attendance-camera-note">
            <Clock3 size={16} aria-hidden="true" />
            <span>
              Jam kerja{" "}
              <strong>
                {schedule.data.startTime}–{schedule.data.endTime}{" "}
                {attendanceTimeZoneLabel()}
              </strong>
            </span>
          </p>
        ) : schedule.isError ? (
          <div className="attendance-load-error">
            <span className="field-hint">Jam kerja belum bisa dimuat.</span>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void schedule.refetch()}
            >
              Muat ulang jadwal
            </button>
          </div>
        ) : null}
        {today.isError && (
          <div className="attendance-load-error">
            <ErrorNotice>
              {errorMessage(today.error, "Ringkasan hari ini gagal dimuat.")}
            </ErrorNotice>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void today.refetch()}
            >
              Muat ulang
            </button>
          </div>
        )}
        <div className="checkpoint-grid">
          <CheckpointCard
            kind="CHECK_IN"
            timestamp={row?.checkInAt}
            punctuality={row?.punctuality}
            waiting={today.isPending}
            onCapture={() => open("CHECK_IN")}
          />
          <CheckpointCard
            kind="CHECK_OUT"
            timestamp={row?.checkOutAt}
            waiting={today.isPending}
            onCapture={() => open("CHECK_OUT")}
          />
        </div>
        <p className="attendance-camera-note">
          <Camera size={16} aria-hidden="true" /> Ambil foto langsung dengan
          kamera untuk setiap check-in dan check-out.
        </p>
      </section>
      <AttendanceHistory />
      {capture && (
        <CameraDialog
          kind={capture}
          onClose={() => setCapture(undefined)}
          onSaved={(result) => recorded(capture, result)}
        />
      )}
    </div>
  );
}
