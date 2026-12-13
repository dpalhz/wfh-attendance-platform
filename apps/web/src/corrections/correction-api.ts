import { ApiError, errorMessage } from "../api/http";
import type { AuthenticatedApiRequest } from "../auth/session";

declare const __CORRECTION_EVIDENCE_MAX_BYTES__: number;

export const evidenceMaxBytes = __CORRECTION_EVIDENCE_MAX_BYTES__;
export const evidenceTypes = ["image/jpeg", "image/png", "image/webp"] as const;

export const correctionStatusLabels = {
  PENDING: "Menunggu review",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
} as const;

export type CorrectionStatus = keyof typeof correctionStatusLabels;
export type CorrectionAction = "approve" | "reject" | "cancel";

export interface Correction {
  correctionId: string;
  employeeId: string;
  attendanceDate: string;
  reason: string;
  requestedCheckInAt: string | null;
  requestedCheckOutAt: string | null;
  evidenceFileId: string | null;
  status: CorrectionStatus;
  createdAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface CorrectionFields {
  attendanceDate: string;
  reason: string;
  requestedCheckInAt?: string;
  requestedCheckOutAt?: string;
}

export function listCorrections(
  request: AuthenticatedApiRequest,
  admin: boolean,
  input: {
    page: number;
    status: CorrectionStatus | "";
    dateFrom: string;
    dateTo: string;
  },
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ page: String(input.page) });
  if (input.status) query.set("status", input.status);
  if (input.dateFrom) query.set("dateFrom", input.dateFrom);
  if (input.dateTo) query.set("dateTo", input.dateTo);
  return request<{
    data: Correction[];
    meta: { totalItems: number; totalPages: number; page: number };
  }>(`/corrections${admin ? "" : "/me"}?${query}`, { signal });
}

export function createCorrection(
  request: AuthenticatedApiRequest,
  body: CorrectionFields & { evidenceFileId?: string },
  key: string,
  signal: AbortSignal,
) {
  return request<Correction>("/corrections", {
    method: "POST",
    body,
    headers: { "Idempotency-Key": key },
    signal,
  });
}

export function decideCorrection(
  request: AuthenticatedApiRequest,
  correctionId: string,
  action: CorrectionAction,
  reason: string,
  key: string,
  signal: AbortSignal,
) {
  return request<Correction>(`/corrections/${correctionId}/${action}`, {
    method: "POST",
    body: reason ? { reason } : undefined,
    headers: { "Idempotency-Key": key },
    signal,
  });
}

export async function loadCorrectionEvidence(
  request: AuthenticatedApiRequest,
  correctionId: string,
  signal: AbortSignal,
) {
  const { downloadUrl } = await request<{ downloadUrl: string }>(
    `/corrections/${correctionId}/evidence`,
    { signal },
  );
  const result = await fetch(downloadUrl, {
    credentials: "omit",
    cache: "no-store",
    signal,
  });
  if (!result.ok) throw new ApiError(result.status);
  return result.blob();
}

export function correctionError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401)
      return "Sesi berakhir. Masuk kembali untuk melanjutkan.";
    if (error.status === 400)
      return "Periksa kembali data pengajuan atau keputusan.";
    if (error.status >= 500) return "Layanan belum merespons. Coba lagi.";
  }
  return errorMessage(error, fallback);
}

export function uncertainResponse(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    error.status >= 500 ||
    error.code === "ABORTED"
  );
}
