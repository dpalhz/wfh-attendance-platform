import { Download, Image as ImageIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/http";
import {
  formatAttendanceDate,
  formatAttendanceDateTime,
  formatAttendanceTime,
} from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import { ErrorNotice, Field, Modal, Spinner } from "../ui/components";
import {
  correctionError,
  correctionStatusLabels,
  decideCorrection,
  loadCorrectionEvidence,
  uncertainResponse,
  type Correction,
  type CorrectionAction,
} from "./correction-api";

const actionLabels = {
  approve: "Setujui",
  reject: "Tolak",
  cancel: "Batalkan pengajuan",
};

export function CorrectionBadge({ status }: { status: Correction["status"] }) {
  return (
    <span
      className={`status-badge correction-status-${status.toLowerCase()}${status === "APPROVED" ? " status-active" : ""}`}
    >
      <span className="status-dot" aria-hidden="true" />{" "}
      {correctionStatusLabels[status]}
    </span>
  );
}

function ProposedTime({ value }: { value: string | null }) {
  return value ? (
    <time dateTime={value}>{formatAttendanceTime(value)}</time>
  ) : (
    <span className="history-missing">—</span>
  );
}

function CorrectionEvidence({ correctionId }: { correctionId: string }) {
  const { request } = useAuth();
  const fetchController = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; filename: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(
    () => () => {
      fetchController.current?.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  async function view() {
    if (fetchController.current) return;
    const controller = new AbortController();
    fetchController.current = controller;
    setLoading(true);
    setError(undefined);
    try {
      const blob = await loadCorrectionEvidence(
        request,
        correctionId,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      objectUrl.current = url;
      const extension =
        blob.type === "image/png"
          ? "png"
          : blob.type === "image/webp"
            ? "webp"
            : "jpg";
      setPreview({ url, filename: `bukti-koreksi.${extension}` });
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(correctionError(failure, "Bukti gagal dimuat. Coba lagi."));
      }
    } finally {
      fetchController.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <section className="correction-evidence" aria-label="Bukti koreksi">
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {loading ? (
        <Spinner label="Memuat bukti…" />
      ) : preview ? (
        <>
          <img src={preview.url} alt="Bukti pengajuan koreksi" />
          <a
            className="button button-secondary"
            href={preview.url}
            download={preview.filename}
          >
            <Download size={16} aria-hidden="true" /> Unduh bukti
          </a>
        </>
      ) : (
        <button
          className="button button-secondary"
          type="button"
          onClick={() => void view()}
        >
          <ImageIcon size={17} aria-hidden="true" />{" "}
          {error ? "Muat ulang bukti" : "Lihat bukti"}
        </button>
      )}
    </section>
  );
}

export function CorrectionDetail({
  correction,
  admin,
  employeeName,
  onClose,
  onSaved,
  onConflict,
}: {
  correction: Correction;
  admin: boolean;
  employeeName?: string;
  onClose: () => void;
  onSaved: (correction: Correction) => void;
  onConflict: () => void;
}) {
  const { request } = useAuth();
  const running = useRef<AbortController | null>(null);
  const intent = useRef<{
    key: string;
    action: CorrectionAction;
    reason: string;
  } | null>(null);
  const [action, setAction] = useState<CorrectionAction>();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const [conflict, setConflict] = useState(false);
  const canDecide = correction.status === "PENDING" && !conflict;

  useEffect(() => () => running.current?.abort(), []);

  function choose(next?: CorrectionAction) {
    setAction(next);
    setReason("");
    setReasonError(undefined);
    setError(undefined);
    intent.current = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || running.current || !canDecide) return;
    const note = reason.trim();
    if (action === "reject" && !note) {
      setReasonError("Isi alasan penolakan.");
      return;
    }
    if (new TextEncoder().encode(note).length > 65_535) {
      setReasonError("Alasan terlalu panjang.");
      return;
    }
    if (
      !intent.current ||
      intent.current.action !== action ||
      intent.current.reason !== note
    ) {
      intent.current = { key: crypto.randomUUID(), action, reason: note };
    }
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const result = await decideCorrection(
        request,
        correction.correctionId,
        action,
        note,
        intent.current.key,
        controller.signal,
      );
      if (!controller.signal.aborted) onSaved(result);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (
        failure instanceof ApiError &&
        failure.status === 409 &&
        failure.code !== "ABORTED"
      ) {
        onConflict();
        setConflict(true);
        setAction(undefined);
        setError(
          "Pengajuan ini sudah diproses. Status terbaru tersedia di daftar koreksi.",
        );
      } else if (uncertainResponse(failure)) {
        setRetryOnly(true);
        setError(
          "Keputusan belum bisa dipastikan tersimpan. Coba lagi untuk memeriksa hasilnya.",
        );
      } else {
        setRetryOnly(false);
        setError(
          correctionError(failure, "Keputusan gagal disimpan. Coba lagi."),
        );
      }
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Modal
      title={admin ? "Review pengajuan" : "Detail pengajuan"}
      description={`Absensi ${formatAttendanceDate(correction.attendanceDate)}`}
      busy={busy}
      onClose={onClose}
    >
      <div className="correction-detail-meta">
        <CorrectionBadge status={correction.status} />
        {admin && <strong>{employeeName ?? correction.employeeId}</strong>}
        <time dateTime={correction.createdAt}>
          Diajukan {formatAttendanceDateTime(correction.createdAt)}
        </time>
        {correction.reviewedAt && (
          <time dateTime={correction.reviewedAt}>
            Diproses {formatAttendanceDateTime(correction.reviewedAt)}
          </time>
        )}
      </div>
      <dl className="correction-proposal">
        <div>
          <dt>Usulan check-in</dt>
          <dd>
            <ProposedTime value={correction.requestedCheckInAt} />
          </dd>
        </div>
        <div>
          <dt>Usulan check-out</dt>
          <dd>
            <ProposedTime value={correction.requestedCheckOutAt} />
          </dd>
        </div>
      </dl>
      <div className="correction-reason">
        <h3>Alasan koreksi</h3>
        <p>{correction.reason}</p>
      </div>
      {correction.rejectionReason && (
        <div className="correction-reason correction-rejection">
          <h3>Alasan penolakan</h3>
          <p>{correction.rejectionReason}</p>
        </div>
      )}
      {correction.evidenceFileId && (
        <CorrectionEvidence correctionId={correction.correctionId} />
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {action && canDecide ? (
        <form
          className="form-stack correction-decision"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <div>
            <h3>{actionLabels[action]} koreksi?</h3>
            {action === "approve" && (
              <p className="field-hint">
                Jam efektif dihitung ulang dari check-in paling awal dan
                check-out paling akhir.
              </p>
            )}
          </div>
          {action !== "cancel" && (
            <Field
              id="correction-decision-reason"
              label={
                action === "reject"
                  ? "Alasan penolakan"
                  : "Catatan persetujuan (opsional)"
              }
              error={reasonError}
            >
              <textarea
                id="correction-decision-reason"
                rows={3}
                value={reason}
                disabled={busy || retryOnly}
                aria-invalid={Boolean(reasonError)}
                aria-describedby={
                  reasonError ? "correction-decision-reason-error" : undefined
                }
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError(undefined);
                }}
              />
            </Field>
          )}
          <div className="form-actions">
            {!retryOnly && (
              <button
                className="button button-secondary"
                type="button"
                disabled={busy}
                onClick={() => choose()}
              >
                Kembali
              </button>
            )}
            <button
              className={`button ${action === "approve" ? "button-primary" : "button-danger"}`}
              type="submit"
              disabled={busy}
            >
              {busy
                ? "Menyimpan…"
                : retryOnly
                  ? "Coba lagi"
                  : actionLabels[action]}
            </button>
          </div>
        </form>
      ) : (
        <div className="form-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
          >
            Tutup
          </button>
          {canDecide &&
            (admin ? (
              <>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => choose("reject")}
                >
                  Tolak
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => choose("approve")}
                >
                  Setujui
                </button>
              </>
            ) : (
              <button
                className="button button-danger"
                type="button"
                onClick={() => choose("cancel")}
              >
                Batalkan pengajuan
              </button>
            ))}
        </div>
      )}
    </Modal>
  );
}
