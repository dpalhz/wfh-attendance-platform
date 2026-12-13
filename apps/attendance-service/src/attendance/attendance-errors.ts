import type { status } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";

export function attendanceError(code: status, message: string) {
  return new RpcException({ code, message });
}
