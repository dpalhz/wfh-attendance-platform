import { status } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";

export function unauthenticated() {
  return new RpcException({
    code: status.UNAUTHENTICATED,
    message: "Invalid credentials or session.",
  });
}

export function invalidAuthRequest() {
  return new RpcException({
    code: status.INVALID_ARGUMENT,
    message: "Invalid authentication request.",
  });
}
