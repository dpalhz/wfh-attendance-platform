import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  maxListSearchLength,
  requestIdHeader,
  uuidPattern,
} from "@wfh/contracts";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";
import type { ValidateSessionRequest } from "@wfh/contracts/generated/auth/v1/ValidateSessionRequest";
import type { Eligibility__Output } from "@wfh/contracts/generated/employee/v1/Eligibility";
import type { EmployeeRequest } from "@wfh/contracts/generated/employee/v1/EmployeeRequest";
import type { SearchEmployeeIdsRequest } from "@wfh/contracts/generated/employee/v1/SearchEmployeeIdsRequest";
import type { SearchEmployeeIdsResponse__Output } from "@wfh/contracts/generated/employee/v1/SearchEmployeeIdsResponse";
import type { File__Output } from "@wfh/contracts/generated/storage/v1/File";
import type { FileRequest } from "@wfh/contracts/generated/storage/v1/FileRequest";
import { firstValueFrom, reduce, type Observable } from "rxjs";
import { attendanceConfig } from "../config";
import { attendanceError } from "./attendance-errors";

interface AuthRpc {
  validateSession(
    input: ValidateSessionRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Identity__Output>;
}
interface EmployeeRpc {
  checkEligibility(
    input: EmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Eligibility__Output>;
  searchEmployeeIds(
    input: SearchEmployeeIdsRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<SearchEmployeeIdsResponse__Output>;
}
interface StorageRpc {
  getFile(
    input: FileRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<File__Output>;
}

type Actor =
  | { role: "ROLE_ADMIN"; userId: string }
  | { role: "ROLE_EMPLOYEE"; userId: string; employeeId: string };

@Injectable()
export class AttendancePeers {
  constructor(
    @Inject("auth") private readonly auth: ClientGrpc,
    @Inject("employee") private readonly employees: ClientGrpc,
    @Inject("storage") private readonly storage: ClientGrpc,
  ) {}

  async authenticate(
    incoming: Metadata,
  ): Promise<{ actor: Actor; metadata: Metadata }> {
    const authorization = incoming.get(authorizationHeader)[0];
    const accessToken =
      typeof authorization === "string"
        ? /^Bearer ([A-Za-z0-9._-]+)$/i.exec(authorization)?.[1]
        : undefined;
    if (!accessToken)
      throw attendanceError(status.UNAUTHENTICATED, "Authentication required.");

    const metadata = new Metadata();
    metadata.set(authorizationHeader, `Bearer ${accessToken}`);
    const requestId = incoming.get(requestIdHeader)[0];
    if (typeof requestId === "string") metadata.set(requestIdHeader, requestId);
    const rpc = this.auth.getService<AuthRpc>(grpcServices.auth.service);
    const user = await this.invoke((options) =>
      rpc.validateSession({ accessToken }, metadata, options),
    );
    if (user.mustChangePassword || !uuidPattern.test(user.userId)) {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    const { role, userId, employeeId } = user;
    if (role === "ROLE_ADMIN") return { actor: { role, userId }, metadata };
    if (
      role === "ROLE_EMPLOYEE" &&
      employeeId &&
      uuidPattern.test(employeeId)
    ) {
      return { actor: { role, userId, employeeId }, metadata };
    }
    throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
  }

  eligibility(employeeId: string, metadata: Metadata) {
    const rpc = this.employees.getService<EmployeeRpc>(
      grpcServices.employee.service,
    );
    return this.invoke((options) =>
      rpc.checkEligibility({ employeeId }, metadata, options),
    );
  }

  matchingEmployees(
    search: string | undefined,
    actor: Actor,
    metadata: Metadata,
  ) {
    if (search === undefined) return undefined;
    if (actor.role !== "ROLE_ADMIN") {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    if ([...search].length > maxListSearchLength) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid employee search.",
      );
    }
    search = search.trim();
    if (!search) return undefined;
    const rpc = this.employees.getService<EmployeeRpc>(
      grpcServices.employee.service,
    );
    return this.invoke((options) =>
      rpc.searchEmployeeIds({ search }, metadata, options).pipe(
        reduce((ids, batch) => {
          for (const id of batch.employeeIds) ids.push(id);
          return ids;
        }, [] as string[]),
      ),
    );
  }

  evidence(fileId: string, metadata: Metadata) {
    const rpc = this.storage.getService<StorageRpc>(
      grpcServices.storage.service,
    );
    return this.invoke((options) => rpc.getFile({ fileId }, metadata, options));
  }

  private async invoke<T>(
    call: (options: CallOptions) => Observable<T>,
  ): Promise<T> {
    try {
      return await firstValueFrom(
        call({ deadline: Date.now() + attendanceConfig.rpcTimeoutMs }),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number"
      ) {
        throw attendanceError(
          error.code,
          "A downstream service could not complete the request.",
        );
      }
      throw error;
    }
  }
}
