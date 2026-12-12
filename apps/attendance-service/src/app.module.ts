import { Module } from "@nestjs/common";
import { provideMysqlDatabase } from "@wfh/runtime";
import { HealthController } from "./health.controller";
import { AttendanceRepository } from "./infrastructure/attendance.repository";

@Module({
  controllers: [HealthController],
  providers: [provideMysqlDatabase(__dirname), AttendanceRepository],
})
export class AppModule {}
