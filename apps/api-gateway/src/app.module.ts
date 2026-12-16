import { grpcClientOptions } from "@wfh/runtime";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { ThrottlerModule } from "@nestjs/throttler";
import { serviceNames } from "@wfh/contracts";
import { gatewayConfig } from "./config";
import { AttendanceClient } from "./attendance/attendance-client";
import { AttendanceController } from "./attendance/attendance.controller";
import { CorrectionController } from "./attendance/correction.controller";
import { ScheduleController } from "./attendance/schedule.controller";
import { AuthClient } from "./auth/auth-client";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { DashboardController } from "./dashboard/dashboard.controller";
import { EmployeeClient } from "./employee/employee-client";
import { EmployeeController } from "./employee/employee.controller";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";
import { StorageClient } from "./storage/storage-client";
import { StorageController } from "./storage/storage.controller";

@Module({
  imports: [
    ThrottlerModule.forRoot([gatewayConfig.loginThrottle]),
    ClientsModule.register(
      serviceNames.map((service) => ({
        name: service,
        transport: Transport.GRPC,
        options: grpcClientOptions(
          "gateway",
          service,
          gatewayConfig.grpcTarget(service),
        ),
      })),
    ),
  ],
  controllers: [
    HealthController,
    AuthController,
    EmployeeController,
    StorageController,
    AttendanceController,
    CorrectionController,
    ScheduleController,
    DashboardController,
  ],
  providers: [
    HealthService,
    AuthClient,
    EmployeeClient,
    StorageClient,
    AttendanceClient,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
