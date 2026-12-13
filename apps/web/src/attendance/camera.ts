import { attendanceConfig } from "./attendance-config";

export function cameraError(error: unknown): string {
  if (!window.isSecureContext) {
    return "Kamera memerlukan HTTPS atau alamat localhost.";
  }
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Izinkan akses kamera di pengaturan situs, lalu aktifkan kamera lagi.";
    }
    if (error.name === "NotFoundError") {
      return "Kamera tidak ditemukan. Sambungkan kamera lalu coba lagi.";
    }
    if (error.name === "NotReadableError") {
      return "Kamera tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera dan coba lagi.";
    }
  }
  return "Kamera belum bisa dibuka. Periksa kamera perangkat lalu coba lagi.";
}

export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera access unavailable");
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: "user" },
      width: { ideal: attendanceConfig.photoMaxEdge },
      height: { ideal: attendanceConfig.photoMaxEdge },
    },
  });
}

export function stopCamera(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export async function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  if (
    video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
    !video.videoWidth ||
    !video.videoHeight
  ) {
    throw new Error("Camera frame unavailable");
  }
  const scale = Math.min(
    1,
    attendanceConfig.photoMaxEdge /
      Math.max(video.videoWidth, video.videoHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Camera capture unavailable");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.type === "image/jpeg" && blob.size) resolve(blob);
        else reject(new Error("Could not encode camera photo"));
      },
      "image/jpeg",
      attendanceConfig.jpegQuality,
    );
  });
}
