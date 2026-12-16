import type { Metadata, CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import { grpcServices } from "@wfh/contracts";
import type { Attendance__Output } from "@wfh/contracts/generated/attendance/v1/Attendance";
import type { Correction__Output } from "@wfh/contracts/generated/attendance/v1/Correction";
import type { GetDailyAttendanceCountsRequest } from "@wfh/contracts/generated/attendance/v1/GetDailyAttendanceCountsRequest";
import type { GetDailyAttendanceCountsResponse__Output } from "@wfh/contracts/generated/attendance/v1/GetDailyAttendanceCountsResponse";
import type { GetScheduleRequest } from "@wfh/contracts/generated/attendance/v1/GetScheduleRequest";
import type { ListAttendanceRequest } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { ListAttendanceResponse__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceResponse";
import type { ListCorrectionsRequest } from "@wfh/contracts/generated/attendance/v1/ListCorrectionsRequest";
import type { ListCorrectionsResponse__Output } from "@wfh/contracts/generated/attendance/v1/ListCorrectionsResponse";
import type { RecordCheckpointRequest } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import type { ReviewCorrectionRequest } from "@wfh/contracts/generated/attendance/v1/ReviewCorrectionRequest";
import type { SetScheduleRequest } from "@wfh/contracts/generated/attendance/v1/SetScheduleRequest";
import type { SubmitCorrectionRequest } from "@wfh/contracts/generated/attendance/v1/SubmitCorrectionRequest";
import type { WorkSchedule__Output } from "@wfh/contracts/generated/attendance/v1/WorkSchedule";
import { callGrpc } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { gatewayConfig } from "../config";

interface AttendanceRpc {
  getSchedule(
    input: GetScheduleRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<WorkSchedule__Output>;
  setSchedule(
    input: SetScheduleRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<WorkSchedule__Output>;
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
  getDailyAttendanceCounts(
    input: GetDailyAttendanceCountsRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<GetDailyAttendanceCountsResponse__Output>;
  submitCorrection(
    input: SubmitCorrectionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Correction__Output>;
  listCorrections(
    input: ListCorrectionsRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<ListCorrectionsResponse__Output>;
  reviewCorrection(
    input: ReviewCorrectionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Correction__Output>;
}

@Injectable()
export class AttendanceClient {
  constructor(@Inject("attendance") private readonly client: ClientGrpc) {}

  record(input: RecordCheckpointRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.recordCheckpoint(input, metadata, options),
    );
  }

  list(input: ListAttendanceRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.listAttendance(input, metadata, options),
    );
  }

  dailyCounts(input: GetDailyAttendanceCountsRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.getDailyAttendanceCounts(input, metadata, options),
    );
  }

  getSchedule(input: GetScheduleRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.getSchedule(input, metadata, options),
    );
  }

  setSchedule(input: SetScheduleRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.setSchedule(input, metadata, options),
    );
  }

  submitCorrection(input: SubmitCorrectionRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.submitCorrection(input, metadata, options),
    );
  }

  listCorrections(input: ListCorrectionsRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.listCorrections(input, metadata, options),
    );
  }

  reviewCorrection(input: ReviewCorrectionRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.reviewCorrection(input, metadata, options),
    );
  }

  private invoke<T>(
    call: (
      rpc: AttendanceRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AttendanceRpc>(
      grpcServices.attendance.service,
    );
    return callGrpc(gatewayConfig.grpcTimeoutMs, (options, metadata) =>
      call(rpc, metadata, options),
    );
  }
}
