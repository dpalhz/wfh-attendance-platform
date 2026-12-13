import { ApiError, errorMessage } from "../api/http";
import {
  PutError,
  uploadAndConfirmFile,
  type FileUploadAttempt,
  type FileUploadProgress,
} from "../api/file-upload";
import type { AuthenticatedApiRequest } from "../auth/session";

export type CheckpointKind = "CHECK_IN" | "CHECK_OUT";

export const actionLabels: Record<CheckpointKind, string> = {
  CHECK_IN: "Check-in",
  CHECK_OUT: "Check-out",
};
export const attendanceStatusLabels = {
  COMPLETE: "Lengkap",
  CHECK_IN_ONLY: "Check-in saja",
  CHECK_OUT_ONLY: "Check-out saja",
} as const;
export type AttendanceStatus = keyof typeof attendanceStatusLabels;

export const punctualityLabels = {
  ON_TIME: "Tepat waktu",
  LATE: "Terlambat",
} as const;

export interface AttendanceRecord {
  attendanceId: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInFileId: string | null;
  checkOutFileId: string | null;
  punctuality: keyof typeof punctualityLabels | null;
}

export interface HistoryFilters {
  dateFrom: string;
  dateTo: string;
  status: AttendanceStatus | "";
}

export function listMyAttendance(
  request: AuthenticatedApiRequest,
  input: Partial<HistoryFilters> & { page?: number; pageSize?: number },
  signal: AbortSignal,
) {
  const query = new URLSearchParams();
  if (input.dateFrom) query.set("dateFrom", input.dateFrom);
  if (input.dateTo) query.set("dateTo", input.dateTo);
  if (input.status) query.set("status", input.status);
  if (input.page) query.set("page", String(input.page));
  if (input.pageSize) query.set("pageSize", String(input.pageSize));
  return request<{
    data: AttendanceRecord[];
    meta: { page: number; totalPages: number; totalItems: number };
  }>(`/attendance/me?${query}`, { signal });
}

export interface SubmissionAttempt extends FileUploadAttempt {
  key: string;
}

export type SubmissionProgress =
  FileUploadProgress | { stage: "record"; percent?: undefined };

export class AttendanceSubmissionError extends Error {
  constructor(
    message: string,
    readonly action: "retry" | "retake" | "retry-record" = "retry",
  ) {
    super(message);
  }
}

export async function submitAttendance(
  request: AuthenticatedApiRequest,
  kind: CheckpointKind,
  photo: Blob,
  attempt: SubmissionAttempt,
  signal: AbortSignal,
  report: (progress: SubmissionProgress) => void,
) {
  try {
    const fileId = await uploadAndConfirmFile(
      request,
      kind,
      photo,
      attempt,
      signal,
      report,
    );
    report({ stage: "record" });
    return await request<AttendanceRecord>(
      `/attendance/${kind === "CHECK_IN" ? "check-in" : "check-out"}`,
      {
        method: "POST",
        body: { fileId },
        headers: { "Idempotency-Key": attempt.key },
        signal,
      },
    );
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof PutError) {
      throw new AttendanceSubmissionError(
        error.status === 403
          ? "Izin upload kedaluwarsa atau ditolak. Coba unggah lagi."
          : "Foto gagal diunggah. Periksa koneksi, lalu coba lagi.",
      );
    }
    if (
      error instanceof ApiError &&
      (error.status === 400 ||
        (attempt.confirmed && error.code === "ALREADY_EXISTS"))
    ) {
      throw new AttendanceSubmissionError(
        "Foto tidak dapat digunakan untuk absensi ini. Ambil foto baru.",
        "retake",
      );
    }
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    ) {
      throw new AttendanceSubmissionError(
        error.status === 401
          ? "Sesi berakhir. Masuk kembali untuk absen."
          : "Akun kamu tidak memiliki akses untuk absen.",
      );
    }
    const recording = attempt.confirmed;
    throw new AttendanceSubmissionError(
      recording
        ? "Absensi belum bisa dipastikan tersimpan. Coba lagi dengan foto yang sama."
        : errorMessage(error, "Foto belum bisa diverifikasi. Coba lagi."),
      recording ? "retry-record" : "retry",
    );
  }
}
