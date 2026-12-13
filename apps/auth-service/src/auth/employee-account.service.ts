import { randomUUID } from "node:crypto";
import { status, type Metadata } from "@grpc/grpc-js";
import { Injectable } from "@nestjs/common";
import { RpcException } from "@nestjs/microservices";
import {
  authorizationHeader,
  usernamePattern,
  uuidPattern,
} from "@wfh/contracts";
import type { CancelEmployeeProvisioningRequest__Output } from "@wfh/contracts/generated/auth/v1/CancelEmployeeProvisioningRequest";
import type { EmployeeAccountRequest__Output } from "@wfh/contracts/generated/auth/v1/EmployeeAccountRequest";
import type { ProvisionEmployeeAccountRequest__Output } from "@wfh/contracts/generated/auth/v1/ProvisionEmployeeAccountRequest";
import { requireEmployeeAuthKey } from "@wfh/runtime";
import { isEmail } from "class-validator";
import { loginConfig } from "../config";
import { AuthRepository } from "../infrastructure/auth.repository";
import { EmployeeAccountRepository } from "../infrastructure/employee-account.repository";
import { invalidAuthRequest } from "./auth-errors";
import { AuthService } from "./auth.service";
import { hashPassword, makeTemporaryPassword } from "./password";

function forbidden() {
  return new RpcException({
    code: status.PERMISSION_DENIED,
    message: "Permission denied.",
  });
}

function conflict() {
  return new RpcException({
    code: status.ALREADY_EXISTS,
    message: "Employee account provisioning conflicts with existing state.",
  });
}

@Injectable()
export class EmployeeAccountService {
  constructor(
    private readonly auth: AuthService,
    private readonly authRepository: AuthRepository,
    private readonly accounts: EmployeeAccountRepository,
  ) {}

  async provision(
    request: ProvisionEmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    requireEmployeeAuthKey(metadata);
    if (
      !uuidPattern.test(request.employeeId) ||
      !uuidPattern.test(request.operationId) ||
      !usernamePattern.test(request.username)
    ) {
      throw invalidAuthRequest();
    }

    const actorId = await this.requireAdmin(metadata);

    const userId = randomUUID();
    const temporaryPassword = makeTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    try {
      await this.authRepository.transaction(async (connection) => {
        const row = await this.accounts.lockProvisioning(
          connection,
          request.operationId,
          request.employeeId,
          actorId,
        );
        if (
          !row ||
          row.employeeId !== request.employeeId ||
          row.cancelledAt ||
          row.userId
        ) {
          throw conflict();
        }
        await this.accounts.createUser(
          connection,
          {
            id: userId,
            employeeId: request.employeeId,
            username: request.username,
            passwordHash,
            actorId,
          },
          request.operationId,
        );
      });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ER_DUP_ENTRY"
      ) {
        throw conflict();
      }
      throw error;
    }
    return { userId, username: request.username, temporaryPassword };
  }

  async cancel(
    request: CancelEmployeeProvisioningRequest__Output,
    metadata: Metadata,
  ) {
    requireEmployeeAuthKey(metadata);
    if (
      !uuidPattern.test(request.employeeId) ||
      !uuidPattern.test(request.operationId)
    ) {
      throw invalidAuthRequest();
    }

    await this.authRepository.transaction(async (connection) => {
      const row = await this.accounts.lockProvisioning(
        connection,
        request.operationId,
        request.employeeId,
      );
      if (!row || row.employeeId !== request.employeeId) {
        throw conflict();
      }
      if (!row.cancelledAt) {
        await this.accounts.cancel(connection, request.operationId, row.userId);
      }
    });
  }

  async deactivate(
    request: EmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    requireEmployeeAuthKey(metadata);
    if (
      !uuidPattern.test(request.employeeId) ||
      (request.actorUserId && !uuidPattern.test(request.actorUserId))
    ) {
      throw invalidAuthRequest();
    }
    await this.authRepository.transaction((connection) =>
      this.accounts.deactivate(
        connection,
        request.employeeId,
        request.actorUserId ?? null,
      ),
    );
  }

  async resetPassword(
    request: EmployeeAccountRequest__Output,
    metadata: Metadata,
  ) {
    requireEmployeeAuthKey(metadata);
    if (!uuidPattern.test(request.employeeId)) {
      throw invalidAuthRequest();
    }
    const actorId = await this.requireAdmin(metadata);
    const temporaryPassword = makeTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    return this.authRepository.transaction(async (connection) => {
      const user = await this.accounts.lockAccount(
        connection,
        request.employeeId,
      );
      if (!user || user.deletedAt || user.status !== "ACTIVE") {
        throw new RpcException({
          code: status.NOT_FOUND,
          message: "Active employee account not found.",
        });
      }
      await this.authRepository.updatePassword(
        connection,
        user.id,
        passwordHash,
        {
          actorId,
          mustChangePassword: true,
        },
      );
      await this.accounts.recordAudit(
        connection,
        user.id,
        actorId,
        "PASSWORD_RESET",
      );
      return { userId: user.id, username: user.username, temporaryPassword };
    });
  }

  async checkEmailAvailable(input: string, metadata: Metadata) {
    requireEmployeeAuthKey(metadata);
    const email = input.trim().toLowerCase();
    if (email.length > 254 || !isEmail(email)) {
      throw invalidAuthRequest();
    }
    if (
      email === loginConfig.bootstrapAdminEmail ||
      (usernamePattern.test(email) &&
        (await this.authRepository.findUserByUsername(email)))
    ) {
      throw new RpcException({
        code: status.ALREADY_EXISTS,
        message: "Email is already used for sign-in.",
      });
    }
  }

  private async requireAdmin(metadata: Metadata): Promise<string> {
    const header = metadata.get(authorizationHeader)[0];
    const token =
      typeof header === "string"
        ? /^Bearer (.+)$/i.exec(header)?.[1]
        : undefined;
    if (!token) {
      throw forbidden();
    }
    const actor = await this.auth.validateSession(token);
    if (
      actor.role !== "ROLE_ADMIN" ||
      actor.mustChangePassword ||
      !actor.userId
    ) {
      throw forbidden();
    }
    return actor.userId;
  }
}
