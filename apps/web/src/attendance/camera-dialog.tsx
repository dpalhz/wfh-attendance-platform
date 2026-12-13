import { Camera, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/session";
import { ErrorNotice, Modal, Spinner } from "../ui/components";
import {
  actionLabels,
  AttendanceSubmissionError,
  submitAttendance,
  type AttendanceRecord,
  type CheckpointKind,
  type SubmissionAttempt,
  type SubmissionProgress,
} from "./attendance-api";
import { cameraError, captureFrame, openCamera, stopCamera } from "./camera";

const progressLabels = {
  prepare: "Menyiapkan upload…",
  upload: "Mengunggah foto…",
  confirm: "Memverifikasi foto…",
  record: "Menyimpan absensi…",
};

export function CameraDialog({
  kind,
  onClose,
  onSaved,
}: {
  kind: CheckpointKind;
  onClose: () => void;
  onSaved: (attendance: AttendanceRecord) => void;
}) {
  const { request } = useAuth();
  const video = useRef<HTMLVideoElement>(null);
  const resources = useRef<{
    stream: MediaStream | null;
    camera: AbortController | null;
    submission: AbortController | null;
    previewUrl: string | null;
  }>({ stream: null, camera: null, submission: null, previewUrl: null });
  const attempt = useRef<SubmissionAttempt | null>(null);
  const [camera, setCamera] = useState<
    "idle" | "opening" | "live" | "capturing"
  >("idle");
  const [videoReady, setVideoReady] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string }>();
  const [error, setError] = useState<AttendanceSubmissionError>();
  const [progress, setProgress] = useState<SubmissionProgress>();
  const busy = Boolean(progress);
  const label = actionLabels[kind].toLowerCase();

  useEffect(() => {
    const active = resources.current;
    return () => {
      active.camera?.abort();
      active.submission?.abort();
      stopCamera(active.stream);
      if (active.previewUrl) URL.revokeObjectURL(active.previewUrl);
    };
  }, []);

  function releaseCamera() {
    const active = resources.current;
    active.camera?.abort();
    active.camera = null;
    stopCamera(active.stream);
    active.stream = null;
    if (video.current) video.current.srcObject = null;
  }

  async function startCamera() {
    releaseCamera();
    setError(undefined);
    setVideoReady(false);
    setCamera("opening");
    const operation = new AbortController();
    resources.current.camera = operation;
    try {
      const stream = await openCamera();
      if (operation.signal.aborted || !video.current) {
        stopCamera(stream);
        return;
      }
      resources.current.stream = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener(
          "ended",
          () => {
            if (operation.signal.aborted) return;
            releaseCamera();
            setCamera("idle");
            setVideoReady(false);
            setError(
              new AttendanceSubmissionError(
                "Kamera terputus. Aktifkan kamera lagi.",
              ),
            );
          },
          { once: true },
        );
      }
      video.current.srcObject = stream;
      setCamera("live");
    } catch (failure) {
      if (operation.signal.aborted) return;
      releaseCamera();
      setCamera("idle");
      setError(new AttendanceSubmissionError(cameraError(failure)));
    }
  }

  async function takePhoto() {
    const element = video.current;
    const operation = resources.current.camera;
    if (!element || !operation || !videoReady) return;
    setError(undefined);
    setCamera("capturing");
    try {
      const blob = await captureFrame(element);
      if (operation.signal.aborted) return;
      const key = crypto.randomUUID();
      const previewUrl = URL.createObjectURL(blob);
      releaseCamera();
      resources.current.previewUrl = previewUrl;
      attempt.current = {
        key,
        uploaded: false,
        confirmed: false,
      };
      setPhoto({ blob, previewUrl });
      setCamera("idle");
    } catch {
      if (operation.signal.aborted) return;
      setCamera("live");
      setError(
        new AttendanceSubmissionError(
          "Foto belum bisa diambil. Coba ambil foto lagi.",
        ),
      );
    }
  }

  function retake() {
    if (resources.current.previewUrl)
      URL.revokeObjectURL(resources.current.previewUrl);
    resources.current.previewUrl = null;
    attempt.current = null;
    setPhoto(undefined);
    void startCamera();
  }

  async function save() {
    const submission = attempt.current;
    if (!photo || !submission || resources.current.submission) return;
    const operation = new AbortController();
    resources.current.submission = operation;
    setProgress({ stage: "prepare" });
    setError(undefined);
    try {
      const attendance = await submitAttendance(
        request,
        kind,
        photo.blob,
        submission,
        operation.signal,
        setProgress,
      );
      if (!operation.signal.aborted) onSaved(attendance);
    } catch (failure) {
      if (operation.signal.aborted) return;
      setError(
        failure instanceof AttendanceSubmissionError
          ? failure
          : new AttendanceSubmissionError("Absensi gagal disimpan. Coba lagi."),
      );
    } finally {
      resources.current.submission = null;
      if (!operation.signal.aborted) setProgress(undefined);
    }
  }

  const streaming = camera === "live" || camera === "capturing";
  return (
    <Modal
      title={`Foto ${label}`}
      description="Ambil foto dengan kamera untuk mencatat absensi."
      busy={busy}
      onClose={onClose}
    >
      <div className="camera-frame" aria-label="Tampilan kamera">
        <video
          ref={video}
          hidden={!streaming}
          autoPlay
          muted
          playsInline
          aria-label="Pratinjau kamera langsung"
          onPlaying={() => setVideoReady(true)}
        />
        {photo && (
          <img src={photo.previewUrl} alt="Foto absensi yang diambil" />
        )}
        {!photo && !(streaming && videoReady) && (
          <div className="camera-placeholder">
            {camera === "idle" ? (
              <>
                <span className="feature-icon" aria-hidden="true">
                  <Camera size={22} />
                </span>
                <p>Kamera belum aktif</p>
              </>
            ) : (
              <Spinner label="Membuka kamera…" />
            )}
          </div>
        )}
      </div>
      {error && <ErrorNotice>{error.message}</ErrorNotice>}
      {progress && (
        <div className="attendance-progress">
          <p role="status">
            {progressLabels[progress.stage]}{" "}
            {progress.percent !== undefined && `${progress.percent}%`}
          </p>
          <progress
            value={progress.percent}
            max={100}
            aria-label="Progres pengiriman absensi"
          />
        </div>
      )}
      <div className="form-actions camera-actions">
        {photo ? (
          <>
            {error?.action !== "retry-record" && (
              <button
                type="button"
                className="button button-secondary"
                onClick={retake}
                disabled={busy}
              >
                <RotateCcw size={16} aria-hidden="true" /> Ambil ulang
              </button>
            )}
            <button
              type="button"
              className="button button-primary"
              onClick={() => void save()}
              disabled={busy || error?.action === "retake"}
            >
              {error && error.action !== "retake"
                ? "Coba lagi"
                : `Kirim ${label}`}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="button button-primary"
            disabled={
              camera === "opening" ||
              camera === "capturing" ||
              (streaming && !videoReady)
            }
            onClick={() => void (streaming ? takePhoto() : startCamera())}
          >
            <Camera size={17} aria-hidden="true" />
            {streaming ? "Ambil foto" : "Aktifkan kamera"}
          </button>
        )}
      </div>
    </Modal>
  );
}
