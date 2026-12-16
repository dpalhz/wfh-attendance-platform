import { status, type Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import { RpcException, type ClientGrpc } from "@nestjs/microservices";
import { grpcServices } from "@wfh/contracts";
import type { ResolveEmployeeEmailRequest } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailRequest";
import type { ResolveEmployeeEmailResponse__Output } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailResponse";
import { callGrpc, throwIfRequestCancelled } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { loginConfig } from "../config";

interface EmployeeRpc {
  resolveEmployeeEmail(
    request: ResolveEmployeeEmailRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<ResolveEmployeeEmailResponse__Output>;
}

@Injectable()
export class EmployeeEmailLookup {
  constructor(@Inject("employee") private readonly client: ClientGrpc) {}

  async findEmployeeId(email: string) {
    const rpc = this.client.getService<EmployeeRpc>(
      grpcServices.employee.service,
    );
    try {
      const result = await callGrpc(
        loginConfig.rpcTimeoutMs,
        (options, metadata) =>
          rpc.resolveEmployeeEmail({ email }, metadata, options),
      );
      return result.employeeId;
    } catch {
      throwIfRequestCancelled();
      throw new RpcException({
        code: status.UNAVAILABLE,
        message: "Employee email lookup unavailable.",
      });
    }
  }
}
