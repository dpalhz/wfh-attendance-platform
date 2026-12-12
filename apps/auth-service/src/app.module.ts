import { Module } from "@nestjs/common";
import { provideMysqlDatabase } from "@wfh/runtime";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { AuthTokens } from "./auth/auth-tokens";
import { EmployeeAccountService } from "./auth/employee-account.service";
import { HealthController } from "./health.controller";
import { AuthRepository } from "./infrastructure/auth.repository";
import { EmployeeAccountRepository } from "./infrastructure/employee-account.repository";

@Module({
  controllers: [HealthController, AuthController],
  providers: [
    provideMysqlDatabase(__dirname),
    AuthRepository,
    AuthService,
    AuthTokens,
    EmployeeAccountRepository,
    EmployeeAccountService,
  ],
})
export class AppModule {}
