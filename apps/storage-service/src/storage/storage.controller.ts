import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { AttendancePhotoRequest__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { CorrectionEvidenceDownloadRequest__Output } from "@wfh/contracts/generated/storage/v1/CorrectionEvidenceDownloadRequest";
import type { FileRequest__Output } from "@wfh/contracts/generated/storage/v1/FileRequest";
import type { PresignUploadRequest__Output } from "@wfh/contracts/generated/storage/v1/PresignUploadRequest";
import { serviceConfig } from "../config";
import { StorageService } from "./storage.service";

@Controller()
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignUpload")
  presignUpload(request: PresignUploadRequest__Output, metadata: Metadata) {
    return this.storage.presignUpload(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ConfirmUpload")
  confirmUpload(request: FileRequest__Output, metadata: Metadata) {
    return this.storage.confirmUpload(request.fileId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetFile")
  getFile(request: FileRequest__Output, metadata: Metadata) {
    return this.storage.getFile(request.fileId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignDownload")
  presignDownload(request: FileRequest__Output, metadata: Metadata) {
    return this.storage.presignDownload(request.fileId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignAttendancePhoto")
  presignAttendancePhoto(
    request: AttendancePhotoRequest__Output,
    metadata: Metadata,
  ) {
    return this.storage.presignAttendancePhoto(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignCorrectionEvidence")
  presignCorrectionEvidence(
    request: CorrectionEvidenceDownloadRequest__Output,
    metadata: Metadata,
  ) {
    return this.storage.presignCorrectionEvidence(
      request.correctionId,
      metadata,
    );
  }
}
