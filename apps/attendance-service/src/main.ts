import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  await app.close();
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
