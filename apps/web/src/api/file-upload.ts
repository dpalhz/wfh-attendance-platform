import type { AuthenticatedApiRequest } from "../auth/session";
import { attendanceConfig } from "../attendance/attendance-config";
import { ApiError } from "./http";

interface UploadCapability {
  fileId: string;
  uploadUrl: string;
  requiredHeaders: Record<string, string>;
  expiresAt: string;
}

export interface FileUploadAttempt {
  capability?: UploadCapability;
  uploaded: boolean;
  confirmed: boolean;
}

export type FileUploadProgress = {
  stage: "prepare" | "upload" | "confirm";
  percent?: number;
};

export class PutError extends Error {
  constructor(readonly status: number) {
    super("File upload failed");
  }
}

function putFile(
  capability: UploadCapability,
  file: Blob,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();

    xhr.upload.onprogress = ({ loaded }) =>
      onProgress(Math.min(100, Math.round((loaded / file.size) * 100)));
    xhr.open("PUT", capability.uploadUrl);
    xhr.timeout = attendanceConfig.uploadTimeoutMs;
    for (const [header, value] of Object.entries(capability.requiredHeaders)) {
      xhr.setRequestHeader(header, value);
    }
    xhr.onload = () => {
      // A retry may receive 412 if MinIO stored the previous PUT before its response was lost.
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 412)
        resolve();
      else reject(new PutError(xhr.status));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new PutError(0));
    xhr.onabort = () => reject(signal.reason);
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(file);
  });
}

export async function uploadAndConfirmFile(
  request: AuthenticatedApiRequest,
  purpose: "CHECK_IN" | "CHECK_OUT" | "CORRECTION_EVIDENCE",
  file: Blob,
  attempt: FileUploadAttempt,
  signal: AbortSignal,
  report: (progress: FileUploadProgress) => void,
): Promise<string> {
  try {
    if (
      !attempt.capability ||
      (!attempt.uploaded &&
        Date.parse(attempt.capability.expiresAt) <= Date.now())
    ) {
      report({ stage: "prepare" });
      attempt.capability = await request<UploadCapability>(
        "/files/presign-upload",
        {
          method: "POST",
          body: { purpose, mimeType: file.type, sizeBytes: file.size },
          signal,
        },
      );
    }
    const capability = attempt.capability;
    if (!attempt.uploaded) {
      report({ stage: "upload", percent: 0 });
      await putFile(capability, file, signal, (percent) =>
        report({ stage: "upload", percent }),
      );
      attempt.uploaded = true;
    }
    if (!attempt.confirmed) {
      report({ stage: "confirm" });
      await request(`/files/${capability.fileId}/confirm`, {
        method: "POST",
        signal,
      });
      attempt.confirmed = true;
    }
    return capability.fileId;
  } catch (error) {
    if (
      !signal.aborted &&
      ((error instanceof PutError && error.status === 403) ||
        (error instanceof ApiError &&
          !attempt.confirmed &&
          (error.status === 404 || error.status === 409)))
    ) {
      attempt.capability = undefined;
      attempt.uploaded = false;
    }
    throw error;
  }
}
