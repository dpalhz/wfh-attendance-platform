import "reflect-metadata";
import { startGrpcService } from "@wfh/runtime";
import { AppModule } from "./app.module";
import { serviceConfig } from "./config";

void startGrpcService(AppModule, serviceConfig).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
