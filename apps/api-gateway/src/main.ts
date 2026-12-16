import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { gatewayConfig } from "./config";
import { HttpErrorFilter } from "./http-error.filter";
import { requestCancellation } from "./request-cancellation";
import { requestLogging } from "./request-logging";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(requestLogging(gatewayConfig.serviceName, gatewayConfig.logLevel));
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
