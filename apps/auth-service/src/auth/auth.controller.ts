import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import { requestIdHeader } from "@wfh/contracts";
import type { ChangePasswordRequest__Output } from "@wfh/contracts/generated/auth/v1/ChangePasswordRequest";
import type { CancelEmployeeProvisioningRequest__Output } from "@wfh/contracts/generated/auth/v1/CancelEmployeeProvisioningRequest";
import type { CheckEmployeeEmailRequest__Output } from "@wfh/contracts/generated/auth/v1/CheckEmployeeEmailRequest";
import type { EmployeeAccountRequest__Output } from "@wfh/contracts/generated/auth/v1/EmployeeAccountRequest";
import type { LoginRequest__Output } from "@wfh/contracts/generated/auth/v1/LoginRequest";
import type { LogoutRequest__Output } from "@wfh/contracts/generated/auth/v1/LogoutRequest";
import type { ProvisionEmployeeAccountRequest__Output } from "@wfh/contracts/generated/auth/v1/ProvisionEmployeeAccountRequest";
import type { RefreshRequest__Output } from "@wfh/contracts/generated/auth/v1/RefreshRequest";
import type { ValidateSessionRequest__Output } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { serviceConfig } from "../config";
import { AuthService } from "./auth.service";
import { EmployeeAccountService } from "./employee-account.service";

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly employeeAccounts: EmployeeAccountService,
  ) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "Login")
  login(request: LoginRequest__Output, metadata: Metadata) {
    return this.auth.login(request, metadata.get(requestIdHeader)[0]);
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

  @GrpcMethod(serviceConfig.rpcServiceName, "ProvisionEmployeeAccount")
  provisionEmployeeAccount(
    request: ProvisionEmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    return this.employeeAccounts.provision(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "CancelEmployeeProvisioning")
  async cancelEmployeeProvisioning(
    request: CancelEmployeeProvisioningRequest__Output,
    metadata: Metadata,
  ) {
    await this.employeeAccounts.cancel(request, metadata);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "DeactivateEmployeeAccount")
  async deactivateEmployeeAccount(
    request: EmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    await this.employeeAccounts.deactivate(request, metadata);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResetEmployeePassword")
  resetEmployeePassword(
    request: EmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    return this.employeeAccounts.resetPassword(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "CheckEmployeeEmailAvailable")
  async checkEmployeeEmailAvailable(
    request: CheckEmployeeEmailRequest__Output,
    metadata: Metadata,
  ) {
    await this.employeeAccounts.checkEmailAvailable(request.email, metadata);
    return {};
  }
}
