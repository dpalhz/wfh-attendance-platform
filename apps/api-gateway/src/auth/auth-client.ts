import type { Metadata, CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import { grpcServices } from "@wfh/contracts";
import type { ChangePasswordRequest } from "@wfh/contracts/generated/auth/v1/ChangePasswordRequest";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { LoginRequest } from "@wfh/contracts/generated/auth/v1/LoginRequest";
import type { LogoutRequest } from "@wfh/contracts/generated/auth/v1/LogoutRequest";
import type { RefreshRequest } from "@wfh/contracts/generated/auth/v1/RefreshRequest";
import type { Session__Output } from "@wfh/contracts/generated/auth/v1/Session";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { callGrpc } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { gatewayConfig } from "../config";

interface AuthRpc {
  login(
    request: LoginRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Session__Output>;
  refresh(
    request: RefreshRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Session__Output>;
  logout(
    request: LogoutRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
  changePassword(
    request: ChangePasswordRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
  validateSession(
    request: ValidateSessionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Identity__Output>;
}

@Injectable()
export class AuthClient {
  constructor(@Inject("auth") private readonly client: ClientGrpc) {}

  login(request: LoginRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.login(request, metadata, options),
    );
  }

  refresh(refreshToken: string) {
    return this.invoke((rpc, metadata, options) =>
      rpc.refresh({ refreshToken }, metadata, options),
    );
  }

  logout(refreshToken: string) {
    return this.invoke((rpc, metadata, options) =>
      rpc.logout({ refreshToken }, metadata, options),
    );
  }

  changePassword(request: ChangePasswordRequest) {
    return this.invoke((rpc, metadata, options) =>
      rpc.changePassword(request, metadata, options),
    );
  }

  validateSession(accessToken: string) {
    return this.invoke((rpc, metadata, options) =>
      rpc.validateSession({ accessToken }, metadata, options),
    );
  }

  private invoke<T>(
    call: (
      rpc: AuthRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    return callGrpc(gatewayConfig.grpcTimeoutMs, (options, metadata) =>
      call(rpc, metadata, options),
    );
  }
}
