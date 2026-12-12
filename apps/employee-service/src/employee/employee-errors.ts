import { status } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";

export function employeeError(code: status, message: string) {
  return new RpcException({ code, message });
}
