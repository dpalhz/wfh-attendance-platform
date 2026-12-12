import { Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import { grpcServices, requestIdHeader } from "@wfh/contracts";
import type { ChangePasswordRequest } from "@wfh/contracts/generated/auth/v1/ChangePasswordRequest";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { LoginRequest } from "@wfh/contracts/generated/auth/v1/LoginRequest";
import type { LogoutRequest } from "@wfh/contracts/generated/auth/v1/LogoutRequest";
import type { RefreshRequest } from "@wfh/contracts/generated/auth/v1/RefreshRequest";
import type { Session__Output } from "@wfh/contracts/generated/auth/v1/Session";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { firstValueFrom, type Observable } from "rxjs";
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

  login(request: LoginRequest, requestId: string) {
    return this.invoke(requestId, (rpc, metadata, options) =>
      rpc.login(request, metadata, options),
    );
  }

  refresh(refreshToken: string, requestId: string) {
    return this.invoke(requestId, (rpc, metadata, options) =>
      rpc.refresh({ refreshToken }, metadata, options),
    );
  }

  logout(refreshToken: string, requestId: string) {
    return this.invoke(requestId, (rpc, metadata, options) =>
      rpc.logout({ refreshToken }, metadata, options),
    );
  }

  changePassword(request: ChangePasswordRequest, requestId: string) {
    return this.invoke(requestId, (rpc, metadata, options) =>
      rpc.changePassword(request, metadata, options),
    );
  }

  validateSession(accessToken: string, requestId: string) {
    return this.invoke(requestId, (rpc, metadata, options) =>
      rpc.validateSession({ accessToken }, metadata, options),
    );
  }

  private invoke<T>(
    requestId: string,
    call: (
      rpc: AuthRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    const metadata = new Metadata();
    metadata.set(requestIdHeader, requestId);
    const options = { deadline: Date.now() + gatewayConfig.grpcTimeoutMs };
    return firstValueFrom(call(rpc, metadata, options));
  }
}
