import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import { healthResponse } from "@wfh/runtime";
import { serviceConfig } from "./config";

@Controller()
export class HealthController {
  @GrpcMethod(serviceConfig.rpcServiceName, "CheckHealth")
  checkHealth() {
    return healthResponse(serviceConfig.serviceName);
  }
}
