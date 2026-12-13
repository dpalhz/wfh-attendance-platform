import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcOptions } from "@wfh/contracts";
import { provideMysqlDatabase } from "@wfh/runtime";
import { AttendanceController } from "./attendance/attendance.controller";
import { AttendancePeers } from "./attendance/attendance-peers";
import { AttendanceService } from "./attendance/attendance.service";
import { attendanceConfig } from "./config";
import { HealthController } from "./health.controller";
import { AttendanceRepository } from "./infrastructure/attendance.repository";

@Module({
  imports: [
    ClientsModule.register(
      (["auth", "employee", "storage"] as const).map((name) => ({
        name,
        transport: Transport.GRPC,
        options: {
          ...grpcOptions(name),
          url: attendanceConfig.grpcTarget(name),
        },
      })),
    ),
  ],
  controllers: [HealthController, AttendanceController],
  providers: [
    provideMysqlDatabase(__dirname),
    AttendanceRepository,
    AttendancePeers,
    AttendanceService,
  ],
})
export class AppModule {}
