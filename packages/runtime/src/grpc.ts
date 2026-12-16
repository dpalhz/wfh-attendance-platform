import {
  status,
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
  createRequestContext,
  RequestCancelledError,
  throwIfRequestCancelled,
  withRequestContext,
  requestContext,
} from "./request-context";
import { authorizeGrpcPeer, grpcServerCredentials } from "./grpc-transport";
import {
  configureLogging,
  correlationFields,
  StructuredNestLogger,
} from "./logging";
import {
  configureRpcLogging,
  recordRpcResponse,
  rpcFailure,
  rpcLogEntry,
  rpcMethodName,
  writeRpcLog,
} from "./rpc-logging";
import {
  loadIdentityVerificationKey,
  readInternalIdentity,
} from "./internal-identity";

class GrpcRequestContext implements NestInterceptor {
  constructor(private readonly service: ServiceName) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const call = context.getArgByIndex<
      ServerUnaryCall<unknown, unknown> | ServerWritableStream<unknown, unknown>
    >(2);
    const deadline = Number(call.getDeadline());
    const path = call.getPath();
    return new Observable<unknown>((subscriber) => {
      const controller = new AbortController();
      const request = createRequestContext({
        requestId: call.metadata.get(requestIdHeader)[0],
        traceparent: call.metadata.get("traceparent")[0],
        tracestate: call.metadata.get("tracestate").join(","),
        signal: controller.signal,
        deadline,
      });
      const entry = rpcLogEntry(
        "incoming",
        rpcMethodName(path),
        correlationFields(request),
      );
      entry.request = context.getArgByIndex<unknown>(0);
      let finished = false;
      const finish = (error?: unknown) => {
        if (finished) return;
        finished = true;
        writeRpcLog(
          entry,
          error === undefined ? { code: status.OK } : rpcFailure(error),
        );
      };
      const cancel = () => {
        const error = new RequestCancelledError(
          Date.now() >= deadline ? status.DEADLINE_EXCEEDED : status.CANCELLED,
        );
        controller.abort(error);
        finish(error);
      };
      call.once("cancelled", cancel);
      subscriber.add(() => {
        call.off("cancelled", cancel);
        finish(new RequestCancelledError());
      });
      if (call.cancelled) cancel();

      try {
        const { method, peer, user } = authorizeGrpcPeer(
          this.service,
          path,
          call.getAuthContext(),
        );
        entry.peer = peer;
        if (user) {
          const auth = readInternalIdentity(call.metadata, this.service);
          entry.userId = auth.identity.userId;
          if (
            auth.identity.mustChangePassword &&
            !(this.service === "auth" && method === "ChangePassword")
          ) {
            throw new RpcException({
              code: status.PERMISSION_DENIED,
              message: "Password change required.",
            });
          }
          request.authentication = auth;
        }
      } catch (error) {
        finish(error);
        throw error;
      }

      withRequestContext(request, () => {
        try {
          throwIfRequestCancelled();
        } catch (error) {
          finish(error);
          throw error;
        }
        subscriber.add(
          next.handle().subscribe({
            next: (value) => {
              recordRpcResponse(entry, value);
              subscriber.next(value);
            },
            error: (error: unknown) => {
              finish(error);
              subscriber.error(error);
            },
            complete: () => {
              finish();
              subscriber.complete();
            },
          }),
        );
      });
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
    logLevel: config.required("logging", "level"),
    rpcPayloads: config.boolean("logging", "rpc_payloads"),
    rpcServiceName: grpcServices[contract].service,
    contract,
    options: { ...grpcOptions(contract), url: `${host}:${port}` },
  };
}

export async function startGrpcService(
  module: Type<unknown>,
  config: ReturnType<typeof readGrpcServiceConfig>,
) {
  configureLogging(config.serviceName, config.logLevel);
  configureRpcLogging({ payloads: config.rpcPayloads });
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    module,
    {
      transport: Transport.GRPC,
      logger: new StructuredNestLogger(),
      options: {
        ...config.options,
        credentials: grpcServerCredentials(config.contract),
      },
    },
  );

  loadIdentityVerificationKey();
  app.useGlobalInterceptors(new GrpcRequestContext(config.contract));
  app.enableShutdownHooks();
  await app.listen();
  return app;
}

export function healthResponse(service: string): HealthResponse {
  return { service, requestId: requestContext()?.requestId ?? "" };
}
