import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
  uuidPattern,
} from "@wfh/contracts";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import { firstValueFrom, type Observable } from "rxjs";
import { storageConfig } from "../config";
import { storageError } from "./storage-errors";

interface AuthRpc {
  validateSession(
    request: ValidateSessionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Identity__Output>;
}

@Injectable()
export class StorageAuth {
  constructor(@Inject("auth") private readonly client: ClientGrpc) {}

  async requireEmployee(incoming: Metadata) {
    const authorization = incoming.get(authorizationHeader)[0];
    const accessToken =
      typeof authorization === "string"
        ? /^Bearer (.+)$/i.exec(authorization)?.[1]
        : undefined;
    if (!accessToken)
      throw storageError(status.UNAUTHENTICATED, "Authentication required.");

    const metadata = new Metadata();
    const requestId = incoming.get(requestIdHeader)[0];
    if (typeof requestId === "string") metadata.set(requestIdHeader, requestId);
    const rpc = this.client.getService<AuthRpc>(grpcServices.auth.service);
    const actor = await firstValueFrom(
      rpc.validateSession({ accessToken }, metadata, {
        deadline: Date.now() + storageConfig.authTimeoutMs,
      }),
    ).catch((error: unknown) => {
      if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number"
      ) {
        throw storageError(
          error.code,
          "Auth Service could not validate the session.",
        );
      }
      throw error;
    });
    if (
      actor.role !== "ROLE_EMPLOYEE" ||
      actor.mustChangePassword ||
      !uuidPattern.test(actor.userId) ||
      !actor.employeeId ||
      !uuidPattern.test(actor.employeeId)
    ) {
      throw storageError(status.PERMISSION_DENIED, "Permission denied.");
    }
    return { userId: actor.userId, employeeId: actor.employeeId };
  }
}
