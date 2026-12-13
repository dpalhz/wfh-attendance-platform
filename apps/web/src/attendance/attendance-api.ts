import { ApiError, errorMessage } from "../api/http";
import type { useAuth } from "../auth/session";
import { attendanceConfig } from "./attendance-config";

type Request = ReturnType<typeof useAuth>["request"];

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

export interface AttendanceRecord {
  attendanceId: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInFileId: string | null;
  checkOutFileId: string | null;
  punctuality: "ON_TIME" | "LATE" | null;
}

export interface HistoryFilters {
  dateFrom: string;
  dateTo: string;
  status: AttendanceStatus | "";
}

export function listMyAttendance(
  request: Request,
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

interface UploadCapability {
  fileId: string;
  uploadUrl: string;
  requiredHeaders: Record<string, string>;
  expiresAt: string;
}

export interface SubmissionAttempt {
  key: string;
  capability?: UploadCapability;
  uploaded: boolean;
  confirmed: boolean;
}

type SubmissionStage = "prepare" | "upload" | "confirm" | "record";
export type SubmissionProgress = { stage: SubmissionStage; percent?: number };

export class AttendanceSubmissionError extends Error {
  constructor(
    message: string,
    readonly action: "retry" | "retake" | "retry-record" = "retry",
  ) {
    super(message);
  }
}

class PutError extends Error {
  constructor(readonly status: number) {
    super("Photo upload failed");
  }
}

function uploadPhoto(
  capability: UploadCapability,
  photo: Blob,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();

    xhr.upload.onprogress = ({ loaded }) =>
      onProgress(Math.min(100, Math.round((loaded / photo.size) * 100)));
    xhr.open("PUT", capability.uploadUrl);
    xhr.timeout = attendanceConfig.uploadTimeoutMs;
    for (const [header, value] of Object.entries(capability.requiredHeaders)) {
      xhr.setRequestHeader(header, value);
    }
    xhr.onload = () => {
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 412)
        resolve();
      else reject(new PutError(xhr.status));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new PutError(0));
    xhr.onabort = () => reject(signal.reason);
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(photo);
  });
}

export async function submitAttendance(
  request: Request,
  kind: CheckpointKind,
  photo: Blob,
  attempt: SubmissionAttempt,
  signal: AbortSignal,
  report: (progress: SubmissionProgress) => void,
) {
  function advance(next: SubmissionStage, percent?: number) {
    report({ stage: next, percent });
  }

  try {
    if (
      !attempt.capability ||
      (!attempt.uploaded &&
        Date.parse(attempt.capability.expiresAt) <= Date.now())
    ) {
      advance("prepare");
      attempt.capability = await request<UploadCapability>(
        "/files/presign-upload",
        {
          method: "POST",
          body: { purpose: kind, mimeType: photo.type, sizeBytes: photo.size },
          signal,
        },
      );
    }
    const capability = attempt.capability;
    if (!attempt.uploaded) {
      advance("upload", 0);
      await uploadPhoto(capability, photo, signal, (percent) =>
        report({ stage: "upload", percent }),
      );
      attempt.uploaded = true;
    }
    if (!attempt.confirmed) {
      advance("confirm");
      await request(`/files/${capability.fileId}/confirm`, {
        method: "POST",
        signal,
      });
      attempt.confirmed = true;
    }
    advance("record");
    return await request<AttendanceRecord>(
      `/attendance/${kind === "CHECK_IN" ? "check-in" : "check-out"}`,
      {
        method: "POST",
        body: { fileId: capability.fileId },
        headers: { "Idempotency-Key": attempt.key },
        signal,
      },
    );
  } catch (error) {
    if (signal.aborted) throw error;
    // These responses leave the photo unbound, so the next retry can sign another PUT.
    if (
      (error instanceof PutError && error.status === 403) ||
      (error instanceof ApiError &&
        !attempt.confirmed &&
        (error.status === 404 || error.status === 409))
    ) {
      attempt.capability = undefined;
      attempt.uploaded = false;
    }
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
