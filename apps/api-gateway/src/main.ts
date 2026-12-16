import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  configureRpcLogging,
  loadIdentitySigningKey,
  StructuredNestLogger,
} from "@wfh/runtime";
import { AppModule } from "./app.module";
import { gatewayConfig } from "./config";
import { HttpErrorFilter } from "./http-error.filter";
import { requestCancellation } from "./request-cancellation";
import { requestLogging } from "./request-logging";

async function bootstrap() {
  loadIdentitySigningKey();
  // Configures the shared logger before Nest writes its startup lines.
  const httpLogging = requestLogging(
    gatewayConfig.serviceName,
    gatewayConfig.logLevel,
  );
  configureRpcLogging({ payloads: gatewayConfig.rpcPayloads });
  const app = await NestFactory.create(AppModule, {
    logger: new StructuredNestLogger(),
  });
  app.use(httpLogging);
  app.use(requestCancellation);
  app.enableCors({
    origin: gatewayConfig.webOrigin,
    credentials: true,
    exposedHeaders: ["Idempotency-Key", "X-Request-Id"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new HttpErrorFilter());
  app.enableShutdownHooks();
  await app.listen(gatewayConfig.port, gatewayConfig.host);
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
