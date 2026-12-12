import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import { grpcServices, type HealthRequest } from "@wfh/contracts";
import { healthResponse } from "@wfh/runtime";

@Controller()
export class HealthController {
  @GrpcMethod(grpcServices.attendance.service, "CheckHealth")
  checkHealth(_request: HealthRequest, metadata: Metadata) {
    return healthResponse("attendance", metadata);
  }
}
