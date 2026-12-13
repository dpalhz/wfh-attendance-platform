import { zodResolver } from "@hookform/resolvers/zod";
import { Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  PutError,
  uploadAndConfirmFile,
  type FileUploadAttempt,
  type FileUploadProgress,
} from "../api/file-upload";
import { ApiError } from "../api/http";
import {
  attendanceTimeZoneLabel,
  toAttendanceTimestamp,
  todayInAttendanceZone,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import { ErrorNotice, Field, Modal } from "../ui/components";
import {
  correctionError,
  createCorrection,
  evidenceMaxBytes,
  evidenceTypes,
  uncertainResponse,
  type Correction,
  type CorrectionFields,
} from "./correction-api";

const validTime = z
  .string()
  .regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/, "Masukkan jam yang valid.");
const schema = z
  .object({
    date: z.iso.date("Pilih tanggal absensi yang valid."),
    checkIn: validTime,
    checkOut: validTime,
    reason: z
      .string()
      .trim()
      .min(1, "Isi alasan koreksi.")
      .refine(
        (reason) => new TextEncoder().encode(reason).length <= 65_535,
        "Alasan terlalu panjang.",
      ),
  })
  .superRefine(({ checkIn, checkOut }, context) => {
    if (!checkIn && !checkOut) {
      context.addIssue({
        code: "custom",
        path: ["checkIn"],
        message: "Isi minimal satu usulan jam.",
      });
    } else if (checkIn && checkOut && checkOut < checkIn) {
      context.addIssue({
        code: "custom",
        path: ["checkOut"],
        message: "Check-out harus sama dengan atau setelah check-in.",
      });
    }
  });

interface CorrectionDraft {
  key: string;
  fields: CorrectionFields;
  file?: File;
  upload: FileUploadAttempt;
}

type Progress = FileUploadProgress | { stage: "submit"; percent?: undefined };
const labels = {
  prepare: "Menyiapkan unggahan…",
  upload: "Mengunggah bukti…",
  confirm: "Memverifikasi bukti…",
  submit: "Mengirim pengajuan…",
};

function uploadError(error: unknown) {
  if (error instanceof PutError)
    return "Bukti gagal diunggah. Periksa koneksi, lalu coba lagi.";
  if (error instanceof ApiError && error.status === 400)
    return "Bukti tidak bisa diverifikasi. Pilih gambar lain.";
  return correctionError(error, "Bukti belum bisa diproses. Coba lagi.");
}

export function CorrectionForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (correction: Correction) => void;
}) {
  const { request } = useAuth();
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState<string>();
  const [error, setError] = useState<string>();
  const [retryOnly, setRetryOnly] = useState(false);
  const [progress, setProgress] = useState<Progress>();
  const uploadInput = useRef<HTMLInputElement>(null);
  const draft = useRef<CorrectionDraft | null>(null);
  const running = useRef<AbortController | null>(null);
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      date: todayInAttendanceZone(),
      checkIn: "",
      checkOut: "",
      reason: "",
    },
  });

  useEffect(() => () => running.current?.abort(), []);

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setError(undefined);
    setFile(undefined);
    if (
      !evidenceTypes.some((type) => type === selected.type) ||
      !selected.size
    ) {
      setFileError("Pilih gambar JPEG, PNG, atau WebP yang valid.");
    } else if (selected.size > evidenceMaxBytes) {
      setFileError(
        `Ukuran bukti maksimal ${evidenceMaxBytes / 1_048_576} MiB.`,
      );
    } else {
      setFileError(undefined);
      setFile(selected);
    }
  }

  function clearFile() {
    if (uploadInput.current) uploadInput.current.value = "";
    setFile(undefined);
    setFileError(undefined);
    setError(undefined);
  }

  async function send(input: CorrectionDraft) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setError(undefined);
    let submitting = false;
    try {
      let evidenceFileId: string | undefined;
      if (input.file) {
        setProgress({ stage: "prepare" });
        evidenceFileId = await uploadAndConfirmFile(
          request,
          "CORRECTION_EVIDENCE",
          input.file,
          input.upload,
          signal,
          setProgress,
        );
      }
      submitting = true;
      setProgress({ stage: "submit" });
      const result = await createCorrection(
        request,
        { ...input.fields, evidenceFileId },
        input.key,
        signal,
      );
      if (!signal.aborted) onSaved(result);
    } catch (failure) {
      if (signal.aborted) return;
      if (submitting && uncertainResponse(failure)) {
        setRetryOnly(true);
        setError(
          "Pengajuan belum bisa dipastikan terkirim. Coba lagi untuk memeriksa pengajuan ini.",
        );
      } else {
        setRetryOnly(false);
        setError(
          submitting
            ? correctionError(failure, "Pengajuan koreksi gagal dikirim.")
            : uploadError(failure),
        );
      }
    } finally {
      running.current = null;
      if (!signal.aborted) setProgress(undefined);
    }
  }

  async function submit({
    date,
    checkIn,
    checkOut,
    reason,
  }: z.infer<typeof schema>) {
    if (fileError) return;
    const fields: CorrectionFields = { attendanceDate: date, reason };
    try {
      if (checkIn)
        fields.requestedCheckInAt = toAttendanceTimestamp(date, checkIn);
    } catch {
      setFieldError("checkIn", {
        message: "Jam check-in tidak valid untuk tanggal ini.",
      });
      return;
    }
    try {
      if (checkOut)
        fields.requestedCheckOutAt = toAttendanceTimestamp(date, checkOut);
    } catch {
      setFieldError("checkOut", {
        message: "Jam check-out tidak valid untuk tanggal ini.",
      });
      return;
    }
    const previous = draft.current;
    if (
      !previous ||
      previous.file !== file ||
      JSON.stringify(previous.fields) !== JSON.stringify(fields)
    ) {
      draft.current = {
        key: crypto.randomUUID(),
        fields,
        file,
        upload:
          previous && previous.file === file
            ? previous.upload
            : { uploaded: false, confirmed: false },
      };
    }
    if (draft.current) await send(draft.current);
  }

  const locked = Boolean(progress) || retryOnly;
  return (
    <Modal
      title="Ajukan koreksi"
      description={`Isi minimal satu usulan jam dalam ${attendanceTimeZoneLabel()}.`}
      busy={Boolean(progress)}
      onClose={onClose}
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => void handleSubmit(submit)(event)}
      >
        <fieldset className="form-stack correction-fields" disabled={locked}>
          <Field
            id="correction-date"
            label="Tanggal absensi"
            error={errors.date?.message}
          >
            <input
              id="correction-date"
              type="date"
              {...register("date")}
              aria-invalid={Boolean(errors.date)}
              aria-describedby={
                errors.date ? "correction-date-error" : undefined
              }
            />
          </Field>
          <div className="correction-times">
            <Field
              id="correction-check-in"
              label="Usulan check-in"
              error={errors.checkIn?.message}
            >
              <input
                id="correction-check-in"
                type="time"
                {...register("checkIn")}
                aria-invalid={Boolean(errors.checkIn)}
                aria-describedby={
                  errors.checkIn ? "correction-check-in-error" : undefined
                }
              />
            </Field>
            <Field
              id="correction-check-out"
              label="Usulan check-out"
              error={errors.checkOut?.message}
            >
              <input
                id="correction-check-out"
                type="time"
                {...register("checkOut")}
                aria-invalid={Boolean(errors.checkOut)}
                aria-describedby={
                  errors.checkOut ? "correction-check-out-error" : undefined
                }
              />
            </Field>
          </div>
          <Field
            id="correction-reason"
            label="Alasan koreksi"
            error={errors.reason?.message}
          >
            <textarea
              id="correction-reason"
              rows={3}
              {...register("reason")}
              aria-invalid={Boolean(errors.reason)}
              aria-describedby={
                errors.reason ? "correction-reason-error" : undefined
              }
              placeholder="Jelaskan jam absensi yang perlu dikoreksi"
            />
          </Field>
          <Field
            id="correction-evidence"
            label="Bukti (opsional)"
            error={fileError}
          >
            <input
              ref={uploadInput}
              id="correction-evidence"
              className="correction-file"
              type="file"
              accept={evidenceTypes.join(",")}
              onChange={pickFile}
              aria-invalid={Boolean(fileError)}
              aria-describedby={
                fileError
                  ? "correction-evidence-error"
                  : "correction-evidence-hint"
              }
            />
            <p className="field-hint" id="correction-evidence-hint">
              JPEG, PNG, atau WebP. Maksimal {evidenceMaxBytes / 1_048_576} MiB.
            </p>
            {(file || fileError) && (
              <div className="correction-file-selected">
                <Paperclip size={15} aria-hidden="true" />
                <span>{file?.name ?? "Bukti belum valid"}</span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Hapus bukti"
                  onClick={clearFile}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            )}
          </Field>
        </fieldset>
        {progress && (
          <div className="attendance-progress">
            <p role="status">
              {labels[progress.stage]}{" "}
              {progress.percent !== undefined && `${progress.percent}%`}
            </p>
            <progress
              value={progress.percent}
              max={100}
              aria-label="Progres pengajuan koreksi"
            />
          </div>
        )}
        <div className="form-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
            disabled={Boolean(progress)}
          >
            Tutup
          </button>
          {retryOnly ? (
            <button
              className="button button-primary"
              type="button"
              disabled={Boolean(progress)}
              onClick={() => {
                if (draft.current) void send(draft.current);
              }}
            >
              Coba lagi
            </button>
          ) : (
            <button
              className="button button-primary"
              type="submit"
              disabled={Boolean(progress) || Boolean(fileError)}
            >
              Kirim pengajuan
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
