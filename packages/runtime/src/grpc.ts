import type { Metadata } from "@grpc/grpc-js";
import type { Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Transport, type MicroserviceOptions } from "@nestjs/microservices";
import {
  grpcOptions,
  requestIdHeader,
  type HealthResponse,
  type ServiceName,
} from "@wfh/contracts";
import { loadConfig } from "./config";

export async function startGrpcService(
  module: Type<unknown>,
  service: ServiceName,
  compiledDirectory: string,
) {
  const config = loadConfig(compiledDirectory);
  const host = config.required("grpc", "host");
  const port = config.positiveInteger("grpc", "port", 65535);
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    module,
    {
      transport: Transport.GRPC,
      options: { ...grpcOptions(service), url: `${host}:${port}` },
    },
  );

  app.enableShutdownHooks();
  await app.listen();
}

export function healthResponse(
  service: ServiceName,
  metadata: Metadata,
): HealthResponse {
  const requestId = metadata.get(requestIdHeader)[0];

  return { service, requestId: typeof requestId === "string" ? requestId : "" };
}
