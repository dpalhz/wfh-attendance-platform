import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
  uuidPattern,
} from "@wfh/contracts";
import type { CorrectionEvidence__Output } from "@wfh/contracts/generated/attendance/v1/CorrectionEvidence";
import type { AttendancePhoto__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhoto";
import type { AttendancePhotoRequest } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { CorrectionEvidenceRequest } from "@wfh/contracts/generated/attendance/v1/CorrectionEvidenceRequest";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { firstValueFrom, type Observable } from "rxjs";
import { storageConfig } from "../config";
import { storageError } from "./storage-errors";

interface AuthRpc {
  validateSession(
    request: ValidateSessionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Identity__Output>;
}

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
  constructor(
    @Inject("auth") private readonly client: ClientGrpc,
    @Inject("attendance") private readonly attendance: ClientGrpc,
  ) {}

  async requireEmployee(incoming: Metadata) {
    const { accessToken, metadata } = this.credentials(incoming);
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    const actor = await this.invoke((options) =>
      rpc.validateSession({ accessToken }, metadata, options),
    );
    if (
      actor.role !== "ROLE_EMPLOYEE" ||
      actor.mustChangePassword ||
      !uuidPattern.test(actor.userId) ||
      !actor.employeeId ||
      !uuidPattern.test(actor.employeeId)
    ) {
      throw storageError(status.PERMISSION_DENIED, "Permission denied.");
    }
    return { userId: actor.userId, employeeId: actor.employeeId };
  }

  correctionEvidence(correctionId: string, incoming: Metadata) {
    const { metadata } = this.credentials(incoming);
    const rpc = this.attendance.getService<AttendanceRpc>(
      grpcServices.attendance.service,
    );
    return this.invoke((options) =>
      rpc.resolveCorrectionEvidence({ correctionId }, metadata, options),
    );
  }

  attendancePhoto(input: AttendancePhotoRequest, incoming: Metadata) {
    const { metadata } = this.credentials(incoming);
    const rpc = this.attendance.getService<AttendanceRpc>(
      grpcServices.attendance.service,
    );
    return this.invoke((options) =>
      rpc.resolveAttendancePhoto(input, metadata, options),
    );
  }

  private credentials(incoming: Metadata) {
    const authorization = incoming.get(authorizationHeader)[0];
    const accessToken =
      typeof authorization === "string"
        ? /^Bearer (.+)$/i.exec(authorization)?.[1]
        : undefined;
    if (!accessToken)
      throw storageError(status.UNAUTHENTICATED, "Authentication required.");
    const metadata = new Metadata();
    metadata.set(authorizationHeader, `Bearer ${accessToken}`);
    const requestId = incoming.get(requestIdHeader)[0];
    if (typeof requestId === "string") metadata.set(requestIdHeader, requestId);
    return { accessToken, metadata };
  }

  private async invoke<T>(
    call: (options: CallOptions) => Observable<T>,
  ): Promise<T> {
    try {
      return await firstValueFrom(
        call({ deadline: Date.now() + storageConfig.authTimeoutMs }),
      );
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
