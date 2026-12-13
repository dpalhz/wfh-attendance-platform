import { useEffect, useState } from "react";
import { errorMessage } from "../api/http";
import { fetchPrivateImage } from "../api/private-image";
import type { CheckpointKind } from "../attendance/attendance-api";
import { formatAttendanceDate } from "../attendance/attendance-format";
import { useAuth } from "../auth/session";
import { ErrorNotice, Modal, Spinner } from "../ui/components";
import type { MonitoringRow } from "./dashboard-api";

export interface PhotoTarget {
  row: MonitoringRow;
  kind: CheckpointKind;
}

export const photoLabels = {
  CHECK_IN: "Foto check-in",
  CHECK_OUT: "Foto check-out",
};

function PhotoPreview({
  target,
  onRetry,
}: {
  target: PhotoTarget;
  onRetry: () => void;
}) {
  const { request } = useAuth();
  const [result, setResult] = useState<{ url: string } | { error: unknown }>();
  const {
    kind,
    row: { attendanceId },
  } = target;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    void fetchPrivateImage(
      request,
      `/attendance/${attendanceId}/photo?type=${kind}`,
      signal,
    )
      .then((image) => {
        if (signal.aborted) return;
        url = URL.createObjectURL(image);
        setResult({ url });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setResult({ error });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [request, attendanceId, kind]);

  if (!result) return <Spinner label="Memuat foto absensi…" />;
  if ("error" in result) {
    return (
      <div className="form-stack">
        <ErrorNotice>
          {errorMessage(result.error, "Foto absensi gagal dimuat.")}
        </ErrorNotice>
        <div className="form-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={onRetry}
          >
            Muat ulang foto
          </button>
        </div>
      </div>
    );
  }
  return (
    <img
      className="dashboard-photo-preview"
      src={result.url}
      alt={photoLabels[kind]}
      onError={() =>
        setResult({ error: new Error("The image could not be displayed.") })
      }
    />
  );
}

export function AttendancePhotoDialog({
  target,
  onClose,
}: {
  target: PhotoTarget;
  onClose: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Modal
      title={photoLabels[target.kind]}
      description={`${target.row.employee?.fullName ?? "Karyawan"} · ${formatAttendanceDate(target.row.attendanceDate)}`}
      onClose={onClose}
    >
      <PhotoPreview
        key={attempt}
        target={target}
        onRetry={() => setAttempt(attempt + 1)}
      />
    </Modal>
  );
}
