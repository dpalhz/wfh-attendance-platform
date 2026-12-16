import {
  status,
  type Metadata,
  type ServerUnaryCall,
  type ServerWritableStream,
} from "@grpc/grpc-js";
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  Type,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  RpcException,
  Transport,
  type MicroserviceOptions,
} from "@nestjs/microservices";
import {
  grpcOptions,
  grpcServices,
  requestIdHeader,
  type HealthResponse,
  type ServiceName,
} from "@wfh/contracts";
import { catchError, Observable, throwError } from "rxjs";
import { loadConfig } from "./config";
import {
  RequestCancelledError,
  throwIfRequestCancelled,
  withRequestCancellation,
} from "./request-cancellation";

class GrpcRequestCancellation implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const call = context.getArgByIndex<
      ServerUnaryCall<unknown, unknown> | ServerWritableStream<unknown, unknown>
    >(2);
    const deadline = Number(call.getDeadline());
    return new Observable<unknown>((subscriber) => {
      const controller = new AbortController();
      const cancel = () =>
        controller.abort(
          new RequestCancelledError(
            Date.now() >= deadline
              ? status.DEADLINE_EXCEEDED
              : status.CANCELLED,
          ),
        );
      call.once("cancelled", cancel);
      subscriber.add(() => call.off("cancelled", cancel));
      if (call.cancelled) cancel();

      withRequestCancellation(
        controller.signal,
        () => {
          throwIfRequestCancelled();
          next.handle().subscribe(subscriber);
        },
        deadline,
      );
    }).pipe(
      catchError((error: unknown) =>
        throwError(() =>
          error instanceof RequestCancelledError
            ? new RpcException({ code: error.code, message: error.message })
            : error,
        ),
      ),
    );
  }
}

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

  app.useGlobalInterceptors(new GrpcRequestCancellation());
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
