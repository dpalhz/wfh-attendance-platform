import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
} from "@wfh/contracts";
import type { CancelEmployeeProvisioningRequest } from "@wfh/contracts/generated/auth/v1/CancelEmployeeProvisioningRequest";
import type { CheckEmployeeEmailRequest } from "@wfh/contracts/generated/auth/v1/CheckEmployeeEmailRequest";
import type { EmployeeAccountRequest } from "@wfh/contracts/generated/auth/v1/EmployeeAccountRequest";
import type { EmployeeCredentials__Output } from "@wfh/contracts/generated/auth/v1/EmployeeCredentials";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { ProvisionEmployeeAccountRequest } from "@wfh/contracts/generated/auth/v1/ProvisionEmployeeAccountRequest";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { setEmployeeAuthKey } from "@wfh/runtime";
import { firstValueFrom, type Observable } from "rxjs";
import { employeeConfig } from "../config";
import { employeeError } from "./employee-errors";

interface AuthRpc {
  validateSession(
    request: ValidateSessionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Identity__Output>;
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

  async actor(metadata: Metadata) {
    const authorization = metadata.get(authorizationHeader)[0];
    const token =
      typeof authorization === "string"
        ? /^Bearer (.+)$/i.exec(authorization)?.[1]
        : undefined;
    if (!token) {
      throw employeeError(status.UNAUTHENTICATED, "Authentication required.");
    }
    const requestId = metadata.get(requestIdHeader)[0];
    const trace = typeof requestId === "string" ? requestId : undefined;
    const actor = await this.invoke(trace, (rpc, outgoing, options) =>
      rpc.validateSession({ accessToken: token }, outgoing, options),
    );
    if (!actor.userId || actor.mustChangePassword) {
      throw employeeError(status.PERMISSION_DENIED, "Permission denied.");
    }
    return { actor, requestId: trace, token };
  }

  provision(employeeId: string, token: string, requestId?: string) {
    return this.invoke(requestId, (rpc, metadata, options) => {
      setEmployeeAuthKey(metadata);
      metadata.set(authorizationHeader, `Bearer ${token}`);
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

  cancel(employeeId: string, requestId?: string) {
    return this.invoke(requestId, (rpc, metadata, options) => {
      setEmployeeAuthKey(metadata);
      return rpc.cancelEmployeeProvisioning(
        { employeeId, operationId: employeeId },
        metadata,
        options,
      );
    });
  }

  deactivate(
    employeeId: string,
    actorUserId: string | null,
    requestId?: string,
  ) {
    return this.invoke(requestId, (rpc, metadata, options) => {
      setEmployeeAuthKey(metadata);
      return rpc.deactivateEmployeeAccount(
        { employeeId, actorUserId: actorUserId ?? undefined },
        metadata,
        options,
      );
    });
  }

  resetPassword(employeeId: string, token: string, requestId?: string) {
    return this.invoke(requestId, (rpc, metadata, options) => {
      setEmployeeAuthKey(metadata);
      metadata.set(authorizationHeader, `Bearer ${token}`);
      return rpc.resetEmployeePassword({ employeeId }, metadata, options);
    });
  }

  checkEmailAvailable(email: string, requestId?: string) {
    return this.invoke(requestId, (rpc, metadata, options) => {
      setEmployeeAuthKey(metadata);
      return rpc.checkEmployeeEmailAvailable({ email }, metadata, options);
    });
  }

  private async invoke<T>(
    requestId: string | undefined,
    call: (
      rpc: AuthRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    const metadata = new Metadata();
    if (requestId) {
      metadata.set(requestIdHeader, requestId);
    }
    try {
      return await firstValueFrom(
        call(rpc, metadata, {
          deadline: Date.now() + employeeConfig.rpcTimeoutMs,
        }),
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
