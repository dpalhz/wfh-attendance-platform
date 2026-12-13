import { timingSafeEqual } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";
import { employeeAuthRpcKeyHeader } from "@wfh/contracts";

function serviceKey(): string {
  const key = process.env.EMPLOYEE_AUTH_RPC_SECRET_KEY;
  if (!key) {
    throw new Error("Missing EMPLOYEE_AUTH_RPC_SECRET_KEY");
  }
  return key;
}

export function setEmployeeAuthKey(metadata: Metadata) {
  metadata.set(employeeAuthRpcKeyHeader, serviceKey());
}

export function requireEmployeeAuthKey(metadata: Metadata) {
  const supplied = metadata.get(employeeAuthRpcKeyHeader)[0];
  const expected = Buffer.from(serviceKey());
  const actual = typeof supplied === "string" ? Buffer.from(supplied) : null;
  if (
    !actual ||
    expected.length !== actual.length ||
    !timingSafeEqual(expected, actual)
  ) {
    throw new RpcException({
      code: status.PERMISSION_DENIED,
      message: "Permission denied.",
    });
  }
}
