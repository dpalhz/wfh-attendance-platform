import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcClientOptions, provideMysqlDatabase } from "@wfh/runtime";
import { employeeConfig } from "./config";
import { AuthPeer } from "./employee/auth-peer";
import { EmployeeEmail } from "./employee/employee-email";
import { EmployeeController } from "./employee/employee.controller";
import { EmployeeService } from "./employee/employee.service";
import { HealthController } from "./health.controller";
import { EmployeeRepository } from "./infrastructure/employee.repository";

@Module({
  imports: [
    ClientsModule.register([
      {
        name: "auth",
        transport: Transport.GRPC,
        options: grpcClientOptions(
          "employee",
          "auth",
          employeeConfig.authTarget,
        ),
      },
    ]),
  ],
  controllers: [HealthController, EmployeeController],
  providers: [
    provideMysqlDatabase(__dirname),
    EmployeeRepository,
    EmployeeEmail,
    EmployeeService,
    AuthPeer,
  ],
})
export class AppModule {}
