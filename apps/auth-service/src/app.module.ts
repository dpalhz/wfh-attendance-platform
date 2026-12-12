import { Module } from "@nestjs/common";
import { provideMysqlDatabase } from "@wfh/runtime";
import { HealthController } from "./health.controller";
import { AuthRepository } from "./infrastructure/auth.repository";

@Module({
  controllers: [HealthController],
  providers: [provideMysqlDatabase(__dirname), AuthRepository],
})
export class AppModule {}
