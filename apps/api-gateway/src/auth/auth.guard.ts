import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { getRequestId } from "../request-logging";
import { AuthClient } from "./auth-client";
import {
  hasPermissions,
  permissionsKey,
  publicIdentity,
  publicKey,
} from "./permissions";

export type AuthenticatedRequest = Request & {
  auth: {
    accessToken: string;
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

    const user = publicIdentity(
      await this.authClient.validateSession(accessToken, getRequestId(request)),
    );
    const required = this.reflector.getAllAndOverride<
      Parameters<typeof hasPermissions>[1]
    >(permissionsKey, targets);
    if (!hasPermissions(user, required)) {
      throw new ForbiddenException();
    }

    request.auth = { accessToken, user };
    return true;
  }
}
