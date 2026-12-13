import type { status } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";

export function storageError(code: status, message: string) {
  return new RpcException({ code, message });
}
