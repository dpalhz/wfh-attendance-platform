import { Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
} from "@wfh/contracts";
import type { Attendance__Output } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { ListAttendanceRequest } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { ListAttendanceResponse__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceResponse";
import type { RecordCheckpointRequest } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import { firstValueFrom, type Observable } from "rxjs";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { gatewayConfig } from "../config";
import { getRequestId } from "../request-logging";

interface AttendanceRpc {
  recordCheckpoint(
    input: RecordCheckpointRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Attendance__Output>;
  listAttendance(
    input: ListAttendanceRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<ListAttendanceResponse__Output>;
}

@Injectable()
export class AttendanceClient {
  constructor(@Inject("attendance") private readonly client: ClientGrpc) {}

  record(input: RecordCheckpointRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.recordCheckpoint(input, metadata, options),
    );
  }

  list(input: ListAttendanceRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.listAttendance(input, metadata, options),
    );
  }

  private invoke<T>(
    request: AuthenticatedRequest,
    call: (
      rpc: AttendanceRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AttendanceRpc>(
      grpcServices.attendance.service,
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
