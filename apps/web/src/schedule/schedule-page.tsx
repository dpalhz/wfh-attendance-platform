import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { ApiError, errorMessage } from "../api/http";
import {
  attendanceTimeZoneLabel,
  formatAttendanceDate,
  tomorrowInAttendanceZone,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import { ErrorNotice, Field, Spinner } from "../ui/components";
import {
  useWorkSchedule,
  type ScheduleFields,
  type WorkSchedule,
} from "./schedule-api";
import "./schedule.css";

const time = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Masukkan jam yang valid.");
const date = z.iso.date("Pilih tanggal berlaku.");
const schema = z
  .object({
    startTime: time,
    endTime: time,
    effectiveFrom: date.refine(
      (value) => value >= tomorrowInAttendanceZone(),
      "Pilih tanggal mulai besok.",
    ),
  })
  .refine(({ startTime, endTime }) => endTime > startTime, {
    path: ["endTime"],
    message: "Jam selesai harus setelah jam mulai.",
  });

const weekdays = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];

function ScheduleEditor({ current }: { current: WorkSchedule }) {
  const { request } = useAuth();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ScheduleFields>({
    resolver: zodResolver(schema),
    defaultValues: {
      effectiveFrom: tomorrowInAttendanceZone(),
      startTime: current.startTime,
      endTime: current.endTime,
    },
  });
  const effectiveFrom = useWatch({ control, name: "effectiveFrom" });
  const validDate =
    date.safeParse(effectiveFrom).success &&
    effectiveFrom >= tomorrowInAttendanceZone();
  const planned = useWorkSchedule(effectiveFrom, validDate);
  const zone = attendanceTimeZoneLabel();

  async function save(fields: ScheduleFields) {
    setNotice(undefined);
    setError(undefined);
    try {
      const saved = await request<WorkSchedule>("/work-schedule", {
        method: "PUT",
        body: fields,
      });
      queryClient.setQueryData(["work-schedule", saved.effectiveFrom], saved);
      void queryClient.invalidateQueries({ queryKey: ["work-schedule"] });
      setNotice(
        `Jadwal berhasil disimpan untuk ${formatAttendanceDate(saved.effectiveFrom)}.`,
      );
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "FAILED_PRECONDITION"
          ? "Tanggal berlaku sudah dimulai. Pilih tanggal mulai besok."
          : errorMessage(failure, "Jadwal gagal disimpan. Coba lagi."),
      );
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="schedule-edit">
      <h2 id="schedule-edit">Atur jam kerja</h2>
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <form
        className="form-stack"
        onSubmit={(event) => void handleSubmit(save)(event)}
        noValidate
      >
        <Field
          id="schedule-date"
          label="Tanggal berlaku"
          error={errors.effectiveFrom?.message}
        >
          <input
            id="schedule-date"
            type="date"
            min={tomorrowInAttendanceZone()}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.effectiveFrom)}
            aria-describedby={
              errors.effectiveFrom
                ? "schedule-date-error"
                : "schedule-date-hint"
            }
            {...register("effectiveFrom")}
          />
          <p className="field-hint" id="schedule-date-hint">
            Pilih tanggal mulai besok. Jadwal baru berlaku sampai perubahan
            berikutnya.
          </p>
          {validDate && planned.data && (
            <p className="field-hint">
              Jam kerja pada tanggal pilihan {planned.data.startTime}–
              {planned.data.endTime} {zone}.
            </p>
          )}
        </Field>
        <div className="schedule-time-fields">
          <Field
            id="schedule-start"
            label={`Jam mulai (${zone})`}
            error={errors.startTime?.message}
          >
            <input
              id="schedule-start"
              type="time"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.startTime)}
              aria-describedby={
                errors.startTime ? "schedule-start-error" : undefined
              }
              {...register("startTime")}
            />
          </Field>
          <Field
            id="schedule-end"
            label={`Jam selesai (${zone})`}
            error={errors.endTime?.message}
          >
            <input
              id="schedule-end"
              type="time"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.endTime)}
              aria-describedby={
                errors.endTime ? "schedule-end-error" : undefined
              }
              {...register("endTime")}
            />
          </Field>
        </div>
        <div className="form-actions">
          <button
            className="button button-primary"
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Menyimpan…" : "Simpan jadwal"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function SchedulePage() {
  const schedule = useWorkSchedule();
  const current = schedule.data;
  return (
    <div className="page narrow-page">
      <header className="section-heading">
        <h1>Jadwal kerja</h1>
      </header>
      <section
        className="panel profile-panel"
        aria-labelledby="schedule-current"
      >
        <div className="profile-heading">
          <span className="feature-icon" aria-hidden="true">
            <CalendarClock size={21} />
          </span>
          <div>
            <h2 id="schedule-current">Jadwal aktif</h2>
            {current && <p className="field-hint">{current.timezone}</p>}
          </div>
        </div>
        {schedule.isPending ? (
          <Spinner label="Memuat jadwal…" />
        ) : schedule.isError && !current ? (
          <div className="attendance-load-error">
            <ErrorNotice>
              {errorMessage(schedule.error, "Jadwal kerja gagal dimuat.")}
            </ErrorNotice>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void schedule.refetch()}
            >
              Coba lagi
            </button>
          </div>
        ) : (
          current && (
            <dl className="profile-fields">
              <div>
                <dt>Jam mulai</dt>
                <dd>
                  <time>{current.startTime}</time>
                </dd>
              </div>
              <div>
                <dt>Jam selesai</dt>
                <dd>
                  <time>{current.endTime}</time>
                </dd>
              </div>
              <div className="schedule-weekdays">
                <dt>Hari yang dihitung untuk tingkat kehadiran</dt>
                <dd>
                  {current.rateWeekdays
                    .map((day) => weekdays[day - 1])
                    .join(", ")}
                </dd>
              </div>
            </dl>
          )
        )}
      </section>
      {current && <ScheduleEditor current={current} />}
    </div>
  );
}
