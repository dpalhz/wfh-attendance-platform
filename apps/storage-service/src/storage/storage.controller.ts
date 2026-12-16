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
  presignUpload(request: PresignUploadRequest__Output) {
    return this.storage.presignUpload(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ConfirmUpload")
  confirmUpload(request: FileRequest__Output) {
    return this.storage.confirmUpload(request.fileId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetFile")
  getFile(request: FileRequest__Output) {
    return this.storage.getFile(request.fileId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignDownload")
  presignDownload(request: FileRequest__Output) {
    return this.storage.presignDownload(request.fileId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignAttendancePhoto")
  presignAttendancePhoto(request: AttendancePhotoRequest__Output) {
    return this.storage.presignAttendancePhoto(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "PresignCorrectionEvidence")
  presignCorrectionEvidence(
    request: CorrectionEvidenceDownloadRequest__Output,
  ) {
    return this.storage.presignCorrectionEvidence(request.correctionId);
  }
}
