import type { Metadata } from "@grpc/grpc-js";
import type { Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Transport, type MicroserviceOptions } from "@nestjs/microservices";
import {
  grpcOptions,
  grpcServices,
  requestIdHeader,
  type HealthResponse,
  type ServiceName,
} from "@wfh/contracts";
import { loadConfig } from "./config";

export function readGrpcServiceConfig(
  config: ReturnType<typeof loadConfig>,
  contract: ServiceName,
) {
  const host = config.required("grpc", "host");
  const port = config.positiveInteger("grpc", "port", 65535);
  return {
    serviceName: config.required("app", "service_name"),
    rpcServiceName: grpcServices[contract].service,
    options: { ...grpcOptions(contract), url: `${host}:${port}` },
  };
}

export async function startGrpcService(
  module: Type<unknown>,
  config: ReturnType<typeof readGrpcServiceConfig>,
) {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    module,
    {
      transport: Transport.GRPC,
      options: config.options,
    },
  );

  app.enableShutdownHooks();
  await app.listen();
}

export function healthResponse(
  service: string,
  metadata: Metadata,
): HealthResponse {
  const requestId = metadata.get(requestIdHeader)[0];

  return { service, requestId: typeof requestId === "string" ? requestId : "" };
}
