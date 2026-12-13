import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcOptions } from "@wfh/contracts";
import { provideMysqlDatabase } from "@wfh/runtime";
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
        name: "auth",
        transport: Transport.GRPC,
        options: { ...grpcOptions("auth"), url: storageConfig.authTarget },
      },
      {
        name: "attendance",
        transport: Transport.GRPC,
        options: {
          ...grpcOptions("attendance"),
          url: storageConfig.attendanceTarget,
        },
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
