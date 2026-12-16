import { type Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import { grpcServices } from "@wfh/contracts";
import type { CancelEmployeeProvisioningRequest } from "@wfh/contracts/generated/auth/v1/CancelEmployeeProvisioningRequest";
import type { CheckEmployeeEmailRequest } from "@wfh/contracts/generated/auth/v1/CheckEmployeeEmailRequest";
import type { EmployeeAccountRequest } from "@wfh/contracts/generated/auth/v1/EmployeeAccountRequest";
import type { EmployeeCredentials__Output } from "@wfh/contracts/generated/auth/v1/EmployeeCredentials";
import type { ProvisionEmployeeAccountRequest } from "@wfh/contracts/generated/auth/v1/ProvisionEmployeeAccountRequest";
import { callGrpc } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { employeeConfig } from "../config";
import { employeeError } from "./employee-errors";

interface AuthRpc {
  provisionEmployeeAccount(
    request: ProvisionEmployeeAccountRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<EmployeeCredentials__Output>;
  cancelEmployeeProvisioning(
    request: CancelEmployeeProvisioningRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
  deactivateEmployeeAccount(
    request: EmployeeAccountRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
  resetEmployeePassword(
    request: EmployeeAccountRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<EmployeeCredentials__Output>;
  checkEmployeeEmailAvailable(
    request: CheckEmployeeEmailRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
}

@Injectable()
export class AuthPeer {
  constructor(@Inject("auth") private readonly client: ClientGrpc) {}

  provision(employeeId: string) {
    return this.invoke((rpc, metadata, options) => {
      return rpc.provisionEmployeeAccount(
        {
          employeeId,
          operationId: employeeId,
          username: `employee-${employeeId}`,
        },
        metadata,
        options,
      );
    });
  }

  cancel(employeeId: string) {
    return this.invoke((rpc, metadata, options) => {
      return rpc.cancelEmployeeProvisioning(
        { employeeId, operationId: employeeId },
        metadata,
        options,
      );
    });
  }

  deactivate(employeeId: string, actorUserId: string | null) {
    return this.invoke((rpc, metadata, options) => {
      return rpc.deactivateEmployeeAccount(
        { employeeId, actorUserId: actorUserId ?? undefined },
        metadata,
        options,
      );
    });
  }

  resetPassword(employeeId: string) {
    return this.invoke((rpc, metadata, options) => {
      return rpc.resetEmployeePassword({ employeeId }, metadata, options);
    });
  }

  checkEmailAvailable(email: string) {
    return this.invoke((rpc, metadata, options) => {
      return rpc.checkEmployeeEmailAvailable({ email }, metadata, options);
    });
  }

  private async invoke<T>(
    call: (
      rpc: AuthRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    try {
      return await callGrpc(employeeConfig.rpcTimeoutMs, (options, metadata) =>
        call(rpc, metadata, options),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number"
      ) {
        throw employeeError(
          error.code,
          "Auth Service could not complete the request.",
        );
      }
      throw error;
    }
  }
}
