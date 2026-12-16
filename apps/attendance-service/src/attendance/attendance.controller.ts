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
  record(request: RecordCheckpointRequest__Output) {
    return this.attendance.record(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListAttendance")
  list(request: ListAttendanceRequest__Output) {
    return this.attendance.list(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetDailyAttendanceCounts")
  dailyCounts(request: GetDailyAttendanceCountsRequest__Output) {
    return this.attendance.dailyCounts(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveAttendancePhoto")
  resolvePhoto(request: AttendancePhotoRequest__Output) {
    return this.attendance.resolvePhoto(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetSchedule")
  getSchedule(request: GetScheduleRequest__Output) {
    return this.schedule.get(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "SetSchedule")
  setSchedule(request: SetScheduleRequest__Output) {
    return this.schedule.set(request);
  }
}
