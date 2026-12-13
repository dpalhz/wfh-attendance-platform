import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import { RpcException, type ClientGrpc } from "@nestjs/microservices";
import { grpcServices, requestIdHeader } from "@wfh/contracts";
import type { ResolveEmployeeEmailRequest } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailRequest";
import type { ResolveEmployeeEmailResponse__Output } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailResponse";
import { setEmployeeAuthKey } from "@wfh/runtime";
import { firstValueFrom, type Observable } from "rxjs";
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

  async findEmployeeId(email: string, requestId: unknown) {
    const rpc = this.client.getService<EmployeeRpc>(
      grpcServices.employee.service,
    );
    const metadata = new Metadata();
    setEmployeeAuthKey(metadata);
    if (typeof requestId === "string") {
      metadata.set(requestIdHeader, requestId);
    }
    try {
      const result = await firstValueFrom(
        rpc.resolveEmployeeEmail({ email }, metadata, {
          deadline: Date.now() + loginConfig.rpcTimeoutMs,
        }),
      );
      return result.employeeId;
    } catch {
      throw new RpcException({
        code: status.UNAVAILABLE,
        message: "Employee email lookup unavailable.",
      });
    }
  }
}
