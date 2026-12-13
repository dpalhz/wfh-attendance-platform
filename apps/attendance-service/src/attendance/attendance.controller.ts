import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { AttendancePhotoRequest__Output } from "@wfh/contracts/generated/attendance/v1/AttendancePhotoRequest";
import type { GetDailyAttendanceCountsRequest__Output } from "@wfh/contracts/generated/attendance/v1/GetDailyAttendanceCountsRequest";
import type { GetScheduleRequest__Output } from "@wfh/contracts/generated/attendance/v1/GetScheduleRequest";
import type { ListAttendanceRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { RecordCheckpointRequest__Output } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import type { SetScheduleRequest__Output } from "@wfh/contracts/generated/attendance/v1/SetScheduleRequest";
import { serviceConfig } from "../config";
import { AttendanceService } from "./attendance.service";
import { ScheduleService } from "./schedule.service";

@Controller()
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly schedule: ScheduleService,
  ) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "RecordCheckpoint")
  record(request: RecordCheckpointRequest__Output, metadata: Metadata) {
    return this.attendance.record(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListAttendance")
  list(request: ListAttendanceRequest__Output, metadata: Metadata) {
    return this.attendance.list(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetDailyAttendanceCounts")
  dailyCounts(
    request: GetDailyAttendanceCountsRequest__Output,
    metadata: Metadata,
  ) {
    return this.attendance.dailyCounts(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveAttendancePhoto")
  resolvePhoto(request: AttendancePhotoRequest__Output, metadata: Metadata) {
    return this.attendance.resolvePhoto(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetSchedule")
  getSchedule(request: GetScheduleRequest__Output, metadata: Metadata) {
    return this.schedule.get(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "SetSchedule")
  setSchedule(request: SetScheduleRequest__Output, metadata: Metadata) {
    return this.schedule.set(request, metadata);
  }
}
