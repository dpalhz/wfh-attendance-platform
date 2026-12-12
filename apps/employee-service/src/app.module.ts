import { Module } from "@nestjs/common";
import { provideMysqlDatabase } from "@wfh/runtime";
import { HealthController } from "./health.controller";
import { EmployeeRepository } from "./infrastructure/employee.repository";

@Module({
  controllers: [HealthController],
  providers: [provideMysqlDatabase(__dirname), EmployeeRepository],
})
export class AppModule {}
