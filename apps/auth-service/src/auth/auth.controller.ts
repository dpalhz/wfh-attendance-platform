import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { ChangePasswordRequest__Output } from "@wfh/contracts/generated/auth/v1/ChangePasswordRequest";
import type { LoginRequest__Output } from "@wfh/contracts/generated/auth/v1/LoginRequest";
import type { LogoutRequest__Output } from "@wfh/contracts/generated/auth/v1/LogoutRequest";
import type { RefreshRequest__Output } from "@wfh/contracts/generated/auth/v1/RefreshRequest";
import type { ValidateSessionRequest__Output } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { serviceConfig } from "../config";
import { AuthService } from "./auth.service";

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "Login")
  login(request: LoginRequest__Output) {
    return this.auth.login(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "Refresh")
  refresh(request: RefreshRequest__Output) {
    return this.auth.refresh(request.refreshToken);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "Logout")
  async logout(request: LogoutRequest__Output) {
    await this.auth.logout(request.refreshToken);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ChangePassword")
  async changePassword(request: ChangePasswordRequest__Output) {
    await this.auth.changePassword(request);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ValidateSession")
  validateSession(request: ValidateSessionRequest__Output) {
    return this.auth.validateSession(request.accessToken);
  }
}
