import { status, type Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import { grpcServices } from "@wfh/contracts";
import type { CorrectionEvidence__Output } from "@wfh/contracts/generated/attendance/v1/CorrectionEvidence";
import type { AttendancePhoto__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhoto";
import type { AttendancePhotoRequest } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { CorrectionEvidenceRequest } from "@wfh/contracts/generated/attendance/v1/CorrectionEvidenceRequest";
import { callGrpc, requireRequestIdentity } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { storageConfig } from "../config";
import { storageError } from "./storage-errors";

interface AttendanceRpc {
  resolveAttendancePhoto(
    input: AttendancePhotoRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<AttendancePhoto__Output>;
  resolveCorrectionEvidence(
    input: CorrectionEvidenceRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<CorrectionEvidence__Output>;
}

@Injectable()
export class StorageAuth {
  constructor(@Inject("attendance") private readonly attendance: ClientGrpc) {}

  requireEmployee() {
    const actor = requireRequestIdentity();
    if (actor.role !== "ROLE_EMPLOYEE" || actor.mustChangePassword) {
      throw storageError(status.PERMISSION_DENIED, "Permission denied.");
    }
    return { userId: actor.userId, employeeId: actor.employeeId };
  }

  correctionEvidence(correctionId: string) {
    const rpc = this.attendance.getService<AttendanceRpc>(
      grpcServices.attendance.service,
    );
    return this.invoke((options, metadata) =>
      rpc.resolveCorrectionEvidence({ correctionId }, metadata, options),
    );
  }

  attendancePhoto(input: AttendancePhotoRequest) {
    const rpc = this.attendance.getService<AttendanceRpc>(
      grpcServices.attendance.service,
    );
    return this.invoke((options, metadata) =>
      rpc.resolveAttendancePhoto(input, metadata, options),
    );
  }

  private async invoke<T>(
    call: (options: CallOptions, metadata: Metadata) => Observable<T>,
  ): Promise<T> {
    try {
      return await callGrpc(storageConfig.rpcTimeoutMs, call);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number"
      ) {
        throw storageError(error.code, "Could not authorize the file request.");
      }
      throw error;
    }
  }
}
