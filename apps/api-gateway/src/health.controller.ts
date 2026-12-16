import { Controller, Get, Query } from "@nestjs/common";
import { serviceNames, type ServiceName } from "@wfh/contracts";
import { IsIn, IsOptional } from "class-validator";
import { Public } from "./auth/permissions";
import { HealthService } from "./health.service";

class ReadinessQuery {
  @IsOptional()
  @IsIn(serviceNames)
  service?: ServiceName;
}

@Public()
@Controller("health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  getLiveness() {
    return { status: "ok" };
  }

  @Get("ready")
  async getReadiness(@Query() query: ReadinessQuery) {
    const services = await this.health.checkReadiness(query.service);

    return { status: "ok", services };
  }
}
