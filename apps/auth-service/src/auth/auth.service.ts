import { randomBytes, randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { verify } from "@node-rs/argon2";
import { refreshTokenPattern, usernamePattern } from "@wfh/contracts";
import { isEmail } from "class-validator";
import { requireRequestIdentity } from "@wfh/runtime";
import type { ChangePasswordRequest__Output } from "@wfh/contracts/generated/auth/v1/ChangePasswordRequest";
import type { Identity } from "@wfh/contracts/generated/auth/v1/Identity";
import type { LoginRequest__Output } from "@wfh/contracts/generated/auth/v1/LoginRequest";
import type { Session } from "@wfh/contracts/generated/auth/v1/Session";
import { jwtConfig, loginConfig, passwordConfig } from "../config";
import {
  AuthRepository,
  type UserRow,
} from "../infrastructure/auth.repository";
import { invalidAuthRequest, unauthenticated } from "./auth-errors";
import {
  AuthTokens,
  hashRefreshToken,
  makeRefreshToken,
  type AccessClaims,
} from "./auth-tokens";

import { hashPassword } from "./password";
import { EmployeeEmailLookup } from "./employee-email-lookup";

function validPassword(password: string, minimum = 1): boolean {
  if (
    typeof password !== "string" ||
    password.length > passwordConfig.maxLength * 2
  ) {
    return false;
  }
  const length = [...password].length;
  return length >= minimum && length <= passwordConfig.maxLength;
}

async function passwordMatches(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

function toIdentity(user: UserRow): Identity {
  return {
    userId: user.id,
    employeeId: user.employeeId ?? undefined,
    role: user.role === "ADMIN" ? "ROLE_ADMIN" : "ROLE_EMPLOYEE",
    mustChangePassword: user.mustChangePassword === 1,
  };
}

@Injectable()
export class AuthService {
  private dummyPasswordHash?: Promise<string>;

  constructor(
    private readonly repository: AuthRepository,
    private readonly tokens: AuthTokens,
    private readonly employeeEmail: EmployeeEmailLookup,
  ) {}

  async login(request: LoginRequest__Output): Promise<Session> {
    const identifier = request.username.trim();
    const email = identifier.toLowerCase();
    if (
      (!usernamePattern.test(identifier) &&
        (identifier.length > 254 || !isEmail(email))) ||
      !validPassword(request.password)
    ) {
      throw invalidAuthRequest();
    }

    const candidate = await this.findLoginUser(identifier, email);
    const passwordHash =
      candidate?.passwordHash ?? (await this.unknownUserHash());
    const matches = await passwordMatches(request.password, passwordHash);
    if (!candidate || candidate.status !== "ACTIVE" || !matches) {
      throw unauthenticated();
    }

    return this.repository.transaction(async (connection) => {
      const user = await this.repository.lockActiveUser(
        connection,
        candidate.id,
      );
      if (
        !user ||
        user.passwordHash !== candidate.passwordHash ||
        user.sessionVersion !== candidate.sessionVersion
      ) {
        throw unauthenticated();
      }

      const sessionId = randomUUID();
      const refreshToken = makeRefreshToken();
      const session = this.makeSession(user, sessionId, refreshToken);
      await this.repository.insertSession(
        connection,
        sessionId,
        user.id,
        hashRefreshToken(refreshToken),
        jwtConfig.refreshTtlSeconds,
      );
      return session;
    });
  }

  private async findLoginUser(identifier: string, email: string) {
    if (usernamePattern.test(identifier)) {
      const user = await this.repository.findUserByUsername(identifier);
      if (user) return user;
    }
    if (email === loginConfig.bootstrapAdminEmail) {
      const admin = await this.repository.findUserByUsername("admin");
      return admin?.role === "ADMIN" ? admin : null;
    }
    if (!isEmail(email)) return null;

    const employeeId = await this.employeeEmail.findEmployeeId(email);
    return employeeId ? this.repository.findEmployeeUser(employeeId) : null;
  }

  async refresh(refreshToken: string): Promise<Session> {
    if (
      typeof refreshToken !== "string" ||
      !refreshTokenPattern.test(refreshToken)
    ) {
      throw unauthenticated();
    }

    const currentHash = hashRefreshToken(refreshToken);
    const existing = await this.repository.findActiveRefreshToken(currentHash);
    if (!existing) {
      throw unauthenticated();
    }

    return this.repository.transaction(async (connection) => {
      const user = await this.repository.lockActiveUser(
        connection,
        existing.userId,
      );
      if (!user) {
        throw unauthenticated();
      }

      const replacement = makeRefreshToken();
      const updated = await this.repository.rotateSession(
        connection,
        existing.id,
        user.id,
        currentHash,
        hashRefreshToken(replacement),
        jwtConfig.refreshTtlSeconds,
      );
      if (!updated) {
        throw unauthenticated();
      }

      return this.makeSession(user, existing.id, replacement);
    });
  }

  async logout(refreshToken: string): Promise<void> {
    if (
      typeof refreshToken === "string" &&
      refreshTokenPattern.test(refreshToken)
    ) {
      await this.repository.revokeRefreshToken(hashRefreshToken(refreshToken));
    }
  }

  async validateSession(accessToken: string): Promise<Identity> {
    const claims = this.tokens.verify(accessToken);
    return {
      ...toIdentity(await this.requireSession(claims)),
      sessionId: claims.sid,
      sessionVersion: claims.sv,
    };
  }

  async changePassword(request: ChangePasswordRequest__Output): Promise<void> {
    if (
      !validPassword(request.currentPassword) ||
      !validPassword(request.newPassword, passwordConfig.minLength) ||
      request.currentPassword === request.newPassword
    ) {
      throw invalidAuthRequest();
    }

    const actor = requireRequestIdentity();
    if (!actor.sessionId || !actor.sessionVersion) throw unauthenticated();
    const claims = {
      sub: actor.userId,
      sid: actor.sessionId,
      sv: actor.sessionVersion,
    };
    const candidate = await this.requireSession(claims);
    if (
      !(await passwordMatches(request.currentPassword, candidate.passwordHash))
    ) {
      throw unauthenticated();
    }

    const nextHash = await hashPassword(request.newPassword);
    await this.repository.transaction(async (connection) => {
      const locked = await this.repository.lockActiveUser(
        connection,
        claims.sub,
      );
      const user =
        locked &&
        (await this.repository.findUserForSession(
          claims.sub,
          claims.sid,
          claims.sv,
          connection,
        ));
      if (!user || user.passwordHash !== candidate.passwordHash) {
        throw unauthenticated();
      }
      await this.repository.updatePassword(connection, user.id, nextHash, {
        actorId: user.id,
        mustChangePassword: false,
      });
    });
  }

  private async requireSession(claims: AccessClaims): Promise<UserRow> {
    const user = await this.repository.findUserForSession(
      claims.sub,
      claims.sid,
      claims.sv,
    );
    if (!user) {
      throw unauthenticated();
    }
    return user;
  }

  private makeSession(
    user: UserRow,
    sessionId: string,
    refreshToken: string,
  ): Session {
    return {
      identity: toIdentity(user),
      accessToken: this.tokens.sign({
        sub: user.id,
        sid: sessionId,
        sv: user.sessionVersion,
      }),
      refreshToken,
      accessExpiresInSeconds: jwtConfig.accessTtlSeconds,
      refreshExpiresInSeconds: jwtConfig.refreshTtlSeconds,
    };
  }

  private unknownUserHash(): Promise<string> {
    return (this.dummyPasswordHash ??= hashPassword(randomBytes(32)));
  }
}
