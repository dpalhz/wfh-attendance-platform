import { Module } from "@nestjs/common";
import { provideMysqlDatabase } from "@wfh/runtime";
import { HealthController } from "./health.controller";
import { StorageRepository } from "./infrastructure/storage.repository";

@Module({
  controllers: [HealthController],
  providers: [provideMysqlDatabase(__dirname), StorageRepository],
})
export class AppModule {}
