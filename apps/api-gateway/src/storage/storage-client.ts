import { Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
} from "@wfh/contracts";
import type { AttendancePhotoRequest } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { CorrectionEvidenceDownloadRequest } from "@wfh/contracts/generated/storage/v1/CorrectionEvidenceDownloadRequest";
import type { File__Output } from "@wfh/contracts/generated/storage/v1/File";
import type { FileRequest } from "@wfh/contracts/generated/storage/v1/FileRequest";
import type { PresignUploadRequest } from "@wfh/contracts/generated/storage/v1/PresignUploadRequest";
import type { PresignedDownload__Output } from "@wfh/contracts/generated/storage/v1/PresignedDownload";
import type { PresignedUpload__Output } from "@wfh/contracts/generated/storage/v1/PresignedUpload";
import { firstValueFrom, type Observable } from "rxjs";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { gatewayConfig } from "../config";
import { getRequestId } from "../request-logging";

interface StorageRpc {
  presignAttendancePhoto(
    input: AttendancePhotoRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<PresignedDownload__Output>;
  presignUpload(
    input: PresignUploadRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<PresignedUpload__Output>;
  confirmUpload(
    input: FileRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<File__Output>;
  presignDownload(
    input: FileRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<PresignedDownload__Output>;
  presignCorrectionEvidence(
    input: CorrectionEvidenceDownloadRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<PresignedDownload__Output>;
}

@Injectable()
export class StorageClient {
  constructor(@Inject("storage") private readonly client: ClientGrpc) {}

  presignUpload(input: PresignUploadRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.presignUpload(input, metadata, options),
    );
  }

  confirmUpload(fileId: string, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.confirmUpload({ fileId }, metadata, options),
    );
  }

  presignDownload(fileId: string, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.presignDownload({ fileId }, metadata, options),
    );
  }

  presignCorrectionEvidence(
    correctionId: string,
    request: AuthenticatedRequest,
  ) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.presignCorrectionEvidence({ correctionId }, metadata, options),
    );
  }

  presignAttendancePhoto(
    input: AttendancePhotoRequest,
    request: AuthenticatedRequest,
  ) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.presignAttendancePhoto(input, metadata, options),
    );
  }

  private invoke<T>(
    request: AuthenticatedRequest,
    call: (
      rpc: StorageRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<StorageRpc>(
      grpcServices.storage.service,
    );
    const metadata = new Metadata();
    metadata.set(requestIdHeader, getRequestId(request));
    metadata.set(authorizationHeader, `Bearer ${request.auth.accessToken}`);
    return firstValueFrom(
      call(rpc, metadata, {
        deadline: Date.now() + gatewayConfig.grpcTimeoutMs,
      }),
    );
  }
}
