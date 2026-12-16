import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcClientOptions, provideMysqlDatabase } from "@wfh/runtime";
import { storageConfig } from "./config";
import { HealthController } from "./health.controller";
import { ObjectStorage } from "./infrastructure/object-storage";
import { StorageRepository } from "./infrastructure/storage.repository";
import { StorageAuth } from "./storage/storage-auth";
import { StorageController } from "./storage/storage.controller";
import { StorageService } from "./storage/storage.service";

@Module({
  imports: [
    ClientsModule.register([
      {
        name: "attendance",
        transport: Transport.GRPC,
        options: grpcClientOptions(
          "storage",
          "attendance",
          storageConfig.attendanceTarget,
        ),
      },
    ]),
  ],
  controllers: [HealthController, StorageController],
  providers: [
    provideMysqlDatabase(__dirname),
    StorageRepository,
    ObjectStorage,
    StorageAuth,
    StorageService,
  ],
})
export class AppModule {}
