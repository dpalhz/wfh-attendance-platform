import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import {
  issueInternalIdentity,
  setRequestIdentity,
  type RequestIdentity,
} from "@wfh/runtime";
import { uuidPattern } from "@wfh/contracts";
import { AuthClient } from "./auth-client";
import {
  hasPermissions,
  permissionsKey,
  publicIdentity,
  publicKey,
} from "./permissions";

export type AuthenticatedRequest = Request & {
  auth: {
    user: ReturnType<typeof publicIdentity>;
  };
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authClient: AuthClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(publicKey, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const accessToken =
      typeof authorization === "string"
        ? /^Bearer ([A-Za-z0-9._-]+)$/i.exec(authorization)?.[1]
        : undefined;
    if (!accessToken) {
      throw new UnauthorizedException();
    }

    const validated = await this.authClient.validateSession(accessToken);
    const user = publicIdentity(validated);
    if (
      !uuidPattern.test(user.userId) ||
      !validated.sessionId ||
      !uuidPattern.test(validated.sessionId) ||
      !validated.sessionVersion ||
      (user.role === "EMPLOYEE" &&
        (!user.employeeId || !uuidPattern.test(user.employeeId)))
    ) {
      throw new BadGatewayException();
    }
    const required = this.reflector.getAllAndOverride<
      Parameters<typeof hasPermissions>[1]
    >(permissionsKey, targets);
    if (!hasPermissions(user, required)) {
      throw new ForbiddenException();
    }

    const common = {
      userId: user.userId,
      mustChangePassword: user.mustChangePassword,
      sessionId: validated.sessionId,
      sessionVersion: validated.sessionVersion,
    };
    const identity: RequestIdentity =
      validated.role === "ROLE_EMPLOYEE" && user.employeeId
        ? { ...common, role: "ROLE_EMPLOYEE", employeeId: user.employeeId }
        : { ...common, role: "ROLE_ADMIN", employeeId: user.employeeId };
    setRequestIdentity(identity, issueInternalIdentity(identity));
    request.auth = { user };
    return true;
  }
}
