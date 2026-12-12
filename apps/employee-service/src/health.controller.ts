import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { HealthRequest } from "@wfh/contracts";
import { healthResponse } from "@wfh/runtime";
import { serviceConfig } from "./config";

@Controller()
export class HealthController {
  @GrpcMethod(serviceConfig.rpcServiceName, "CheckHealth")
  checkHealth(_request: HealthRequest, metadata: Metadata) {
    return healthResponse(serviceConfig.serviceName, metadata);
  }
}
