import { randomUUID } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { filePurposes, uuidPattern } from "@wfh/contracts";
import type { File } from "@wfh/contracts/generated/storage/v1/File";
import type { PresignUploadRequest__Output } from "@wfh/contracts/generated/storage/v1/PresignUploadRequest";
import type { AttendancePhotoRequest__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import { storageConfig } from "../config";
import { ObjectStorage } from "../infrastructure/object-storage";
import {
  StorageRepository,
  type StorageFileRow,
} from "../infrastructure/storage.repository";
import { isImageMime } from "./image-signature";
import { StorageAuth } from "./storage-auth";
import { storageError } from "./storage-errors";

function fileId(input: string): string {
  if (!uuidPattern.test(input))
    throw storageError(status.INVALID_ARGUMENT, "Invalid file ID.");
  return input.toLowerCase();
}

function requireFile(row: StorageFileRow | null): StorageFileRow {
  if (!row) throw storageError(status.NOT_FOUND, "File not found.");
  return row;
}

function metadataResponse(row: StorageFileRow): File {
  return {
    fileId: row.id,
    ownerId: row.ownerId,
    purpose: `FILE_PURPOSE_${row.purpose}`,
    status: `FILE_STATUS_${row.status}`,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
  };
}

@Injectable()
export class StorageService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(StorageService.name);
  private cleanupTimer?: NodeJS.Timeout;
  private cleaning = false;

  constructor(
    private readonly repository: StorageRepository,
    private readonly objects: ObjectStorage,
    private readonly auth: StorageAuth,
  ) {}

  onApplicationBootstrap() {
    if (
      this.objects.isConfigured() &&
      process.env[storageConfig.dbPasswordEnv]
    ) {
      this.cleanupTimer = setInterval(
        () => void this.cleanupPending(),
        storageConfig.cleanupIntervalMs,
      ).unref();
    }
  }

  onApplicationShutdown() {
    clearInterval(this.cleanupTimer);
  }

  async presignUpload(input: PresignUploadRequest__Output, metadata: Metadata) {
    const actor = await this.auth.requireEmployee(metadata);
    const purpose = filePurposes.find(
      (value) => input.purpose === `FILE_PURPOSE_${value}`,
    );
    const maxBytes =
      purpose === "CORRECTION_EVIDENCE"
        ? storageConfig.correctionMaxBytes
        : storageConfig.attendanceMaxBytes;
    const mimeType = input.mimeType.trim().toLowerCase();
    if (
      !purpose ||
      !isImageMime(mimeType) ||
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > maxBytes
    ) {
      throw storageError(
        status.INVALID_ARGUMENT,
        "Unsupported file purpose, type, or size.",
      );
    }
    const id = randomUUID();
    const objectKey = `files/${id}`;
    const signed = await this.objects.presignUpload(
      objectKey,
      mimeType,
      input.sizeBytes,
    );
    await this.repository.insertPending(
      {
        id,
        ownerId: actor.employeeId,
        purpose,
        objectKey,
        mimeType,
        sizeBytes: input.sizeBytes,
      },
      actor.userId,
    );
    return { fileId: id, ...signed };
  }

  async confirmUpload(input: string, metadata: Metadata) {
    const id = fileId(input);
    const actor = await this.auth.requireEmployee(metadata);
    return this.repository.transaction(async (connection) => {
      const row = requireFile(
        await this.repository.findOwnedFile(id, actor.employeeId, connection),
      );
      if (row.status === "READY") return metadataResponse(row);
      if (!isImageMime(row.mimeType)) {
        throw storageError(status.INVALID_ARGUMENT, "Unsupported image type.");
      }
      await this.objects.verifyImage(
        row.objectKey,
        row.mimeType,
        row.sizeBytes,
      );
      await this.repository.markReady(connection, id, actor.userId);
      return metadataResponse({ ...row, status: "READY" });
    });
  }

  async getFile(input: string, metadata: Metadata) {
    const id = fileId(input);
    const actor = await this.auth.requireEmployee(metadata);
    const row = requireFile(
      await this.repository.findOwnedFile(id, actor.employeeId),
    );
    return metadataResponse(row);
  }

  async presignDownload(input: string, metadata: Metadata) {
    const id = fileId(input);
    const actor = await this.auth.requireEmployee(metadata);
    const row = requireFile(
      await this.repository.findOwnedFile(id, actor.employeeId),
    );
    if (row.status !== "READY") {
      throw storageError(
        status.FAILED_PRECONDITION,
        "File must be confirmed before downloading.",
      );
    }
    return this.objects.presignDownload(row.objectKey, row.mimeType);
  }

  async presignCorrectionEvidence(correctionId: string, metadata: Metadata) {
    if (!uuidPattern.test(correctionId)) {
      throw storageError(status.INVALID_ARGUMENT, "Invalid correction ID.");
    }
    const association = await this.auth.correctionEvidence(
      correctionId,
      metadata,
    );
    const row = requireFile(
      await this.repository.findOwnedFile(
        association.fileId,
        association.ownerId,
      ),
    );
    if (row.purpose !== "CORRECTION_EVIDENCE" || row.status !== "READY") {
      throw storageError(status.NOT_FOUND, "Evidence file not found.");
    }
    return this.objects.presignDownload(row.objectKey, row.mimeType);
  }

  async presignAttendancePhoto(
    input: AttendancePhotoRequest__Output,
    metadata: Metadata,
  ) {
    const association = await this.auth.attendancePhoto(input, metadata);
    const row = requireFile(
      await this.repository.findOwnedFile(
        association.fileId,
        association.ownerId,
      ),
    );
    const purpose = association.correctionEvidence
      ? "CORRECTION_EVIDENCE"
      : input.type === "CHECKPOINT_TYPE_CHECK_IN"
        ? "CHECK_IN"
        : "CHECK_OUT";
    if (row.purpose !== purpose || row.status !== "READY") {
      throw storageError(status.NOT_FOUND, "Attendance photo not found.");
    }
    return this.objects.presignDownload(row.objectKey, row.mimeType);
  }

  private async cleanupPending() {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      const age = storageConfig.pendingRetentionSeconds;
      const ids = await this.repository.expiredPendingIds(
        age,
        storageConfig.cleanupBatchSize,
      );
      for (const id of ids) {
        try {
          await this.repository.transaction(async (connection) => {
            const key = await this.repository.lockExpiredPending(
              connection,
              id,
              age,
            );
            if (key) {
              await this.objects.deleteObject(key);
              await this.repository.softDeletePending(connection, id);
            }
          });
        } catch {
          this.logger.warn("Pending upload cleanup will be retried.");
        }
      }
    } catch {
      this.logger.warn("Could not load expired pending uploads.");
    } finally {
      this.cleaning = false;
    }
  }
}
