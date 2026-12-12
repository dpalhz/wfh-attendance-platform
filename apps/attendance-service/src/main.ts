import "reflect-metadata";
import { startGrpcService } from "@wfh/runtime";
import { AppModule } from "./app.module";

void startGrpcService(AppModule, "attendance", __dirname).catch(
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
