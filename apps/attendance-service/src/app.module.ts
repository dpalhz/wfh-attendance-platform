import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcClientOptions, provideMysqlDatabase } from "@wfh/runtime";
import { AttendanceController } from "./attendance/attendance.controller";
import { AttendancePeers } from "./attendance/attendance-peers";
import { AttendanceService } from "./attendance/attendance.service";
import { CorrectionController } from "./attendance/correction.controller";
import { CorrectionService } from "./attendance/correction.service";
import { ScheduleService } from "./attendance/schedule.service";
import { attendanceConfig } from "./config";
import { HealthController } from "./health.controller";
import { AttendanceRepository } from "./infrastructure/attendance.repository";
import { CorrectionRepository } from "./infrastructure/correction.repository";
import { ScheduleRepository } from "./infrastructure/schedule.repository";

@Module({
  imports: [
    ClientsModule.register(
      (["employee", "storage"] as const).map((name) => ({
        name,
        transport: Transport.GRPC,
        options: grpcClientOptions(
          "attendance",
          name,
          attendanceConfig.grpcTarget(name),
        ),
      })),
    ),
  ],
  controllers: [HealthController, AttendanceController, CorrectionController],
  providers: [
    provideMysqlDatabase(__dirname),
    AttendanceRepository,
    AttendancePeers,
    AttendanceService,
    CorrectionRepository,
    CorrectionService,
    ScheduleRepository,
    ScheduleService,
  ],
})
export class AppModule {}
