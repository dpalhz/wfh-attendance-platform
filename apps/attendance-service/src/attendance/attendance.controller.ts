import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { ListAttendanceRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListAttendanceRequest";
import type { RecordCheckpointRequest__Output } from "@wfh/contracts/generated/attendance/v1/RecordCheckpointRequest";
import { serviceConfig } from "../config";
import { AttendanceService } from "./attendance.service";

@Controller()
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "RecordCheckpoint")
  record(request: RecordCheckpointRequest__Output, metadata: Metadata) {
    return this.attendance.record(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListAttendance")
  list(request: ListAttendanceRequest__Output, metadata: Metadata) {
    return this.attendance.list(request, metadata);
  }
}
