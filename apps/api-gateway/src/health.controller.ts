import { Controller, Get, Query, Req } from "@nestjs/common";
import { serviceNames, type ServiceName } from "@wfh/contracts";
import { IsIn, IsOptional } from "class-validator";
import type { Request } from "express";
import { Public } from "./auth/permissions";
import { HealthService } from "./health.service";
import { getRequestId } from "./request-logging";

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
  async getReadiness(@Req() request: Request, @Query() query: ReadinessQuery) {
    const services = await this.health.checkReadiness(
      getRequestId(request),
      query.service,
    );

    return { status: "ok", services };
  }
}
