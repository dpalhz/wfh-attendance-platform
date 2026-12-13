import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcOptions } from "@wfh/contracts";
import { provideMysqlDatabase } from "@wfh/runtime";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { AuthTokens } from "./auth/auth-tokens";
import { EmployeeAccountService } from "./auth/employee-account.service";
import { EmployeeEmailLookup } from "./auth/employee-email-lookup";
import { loginConfig } from "./config";
import { HealthController } from "./health.controller";
import { AuthRepository } from "./infrastructure/auth.repository";
import { EmployeeAccountRepository } from "./infrastructure/employee-account.repository";

@Module({
  imports: [
    ClientsModule.register([
      {
        name: "employee",
        transport: Transport.GRPC,
        options: {
          ...grpcOptions("employee"),
          url: loginConfig.employeeTarget,
        },
      },
    ]),
  ],
  controllers: [HealthController, AuthController],
  providers: [
    provideMysqlDatabase(__dirname),
    AuthRepository,
    AuthService,
    AuthTokens,
    EmployeeAccountRepository,
    EmployeeAccountService,
    EmployeeEmailLookup,
  ],
})
export class AppModule {}
