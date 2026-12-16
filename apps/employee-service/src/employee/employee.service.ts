import { status, type Metadata } from "@grpc/grpc-js";
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import {
  maxListPageSize,
  maxListSearchLength,
  uuidPattern,
} from "@wfh/contracts";
import type { Employee } from "@wfh/contracts/generated/employee/v1/Employee";
import type { GetEligibilityWindowsRequest__Output } from "@wfh/contracts/generated/employee/v1/GetEligibilityWindowsRequest";
import type { CreateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/CreateEmployeeRequest";
import type { ListEmployeesRequest__Output } from "@wfh/contracts/generated/employee/v1/ListEmployeesRequest";
import type { UpdateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/UpdateEmployeeRequest";
import {
  calendarInZone,
  isMonthDateRange,
  listPage,
  requireEmployeeAuthKey,
  withoutRequestCancellation,
} from "@wfh/runtime";
import { isEmail } from "class-validator";
import { employeeConfig } from "../config";
import {
  EmployeeRepository,
  employeeSortColumns,
  type EmployeeRow,
  type EmployeeStatus,
} from "../infrastructure/employee.repository";
import { AuthPeer } from "./auth-peer";
import { EmployeeEmail } from "./employee-email";
import { employeeError } from "./employee-errors";

type Authorization = Awaited<ReturnType<AuthPeer["actor"]>>;

function resourceId(id: string): string {
  if (!uuidPattern.test(id)) {
    throw employeeError(
      status.INVALID_ARGUMENT,
      "Invalid employee or operation ID.",
    );
  }
  return id.toLowerCase();
}

function nonempty(value: string, maxLength: number): string {
  const clean = value.trim();
  if (!clean || [...clean].length > maxLength) {
    throw employeeError(status.INVALID_ARGUMENT, "Invalid employee fields.");
  }
  return clean;
}

function duplicate(error: unknown): boolean {
  return (
    error instanceof Error && "code" in error && error.code === "ER_DUP_ENTRY"
  );
}

function conflict() {
  return employeeError(
    status.ALREADY_EXISTS,
    "Employee number, email, or provisioning operation already exists.",
  );
}

function missing() {
  return employeeError(status.NOT_FOUND, "Employee not found.");
}

@Injectable()
export class EmployeeService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(EmployeeService.name);
  private timer?: NodeJS.Timeout;
  private reconciling = false;

  constructor(
    private readonly repository: EmployeeRepository,
    private readonly email: EmployeeEmail,
    private readonly auth: AuthPeer,
  ) {}

  onApplicationBootstrap() {
    if (
      process.env.EMPLOYEE_AUTH_RPC_SECRET_KEY &&
      process.env[employeeConfig.dbPasswordEnv]
    ) {
      this.timer = setInterval(
        () => void this.reconcile(),
        employeeConfig.reconcileIntervalMs,
      ).unref();
    }
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async create(request: CreateEmployeeRequest__Output, metadata: Metadata) {
    const authorization = await this.auth.actor(metadata);
    const actorId = this.admin(authorization);
    const id = resourceId(request.operationId);
    const email = this.validEmail(request.email);
    const input = {
      employeeNumber: nonempty(request.employeeNumber, 64),
      fullName: nonempty(request.fullName, 160),
      emailEncrypted: this.email.encrypt(id, email),
      emailBlindIndex: this.email.searchIndex(email),
    };
    await this.auth.checkEmailAvailable(email, authorization.requestId);
    try {
      await this.repository.insertDraft(id, actorId, input);
    } catch (error) {
      if (!duplicate(error)) {
        throw error;
      }
      // A retry with the same operation ID can recover an existing draft.
    }

    let provisioningStarted = false;
    try {
      return await this.repository.transaction(async (connection) => {
        const row = await this.repository.lock(connection, id);
        if (
          !row ||
          row.deletedAt ||
          row.lifecycleState !== "PROVISIONING" ||
          row.createdBy !== actorId ||
          row.employeeNumber !== input.employeeNumber ||
          row.fullName !== input.fullName ||
          !row.emailBlindIndex.equals(input.emailBlindIndex)
        ) {
          throw conflict();
        }

        provisioningStarted = true;
        const credentials = await this.auth.provision(
          id,
          authorization.token,
          authorization.requestId,
        );
        if (
          !credentials.userId ||
          !credentials.username ||
          !credentials.temporaryPassword
        ) {
          throw employeeError(
            status.INTERNAL,
            "Auth Service returned incomplete credentials.",
          );
        }
        await this.repository.markReady(connection, id, actorId);
        return {
          employee: this.toEmployee({ ...row, status: "ACTIVE" }),
          credentials: { ...credentials, email },
        };
      });
    } catch (error) {
      if (provisioningStarted) {
        try {
          // Auth may have committed before the caller disconnected.
          await withoutRequestCancellation(() =>
            this.cancelDraft(id, authorization.requestId),
          );
        } catch {
          this.logger.warn("Employee provisioning cleanup will be retried.");
        }
      }
      throw error;
    }
  }

  async get(rawId: string, metadata: Metadata) {
    const id = resourceId(rawId);
    await this.requireRead(id, metadata);
    const row = await this.repository.findById(id);
    if (!row) {
      throw missing();
    }
    return this.toEmployee(row);
  }

  async eligibility(rawId: string, metadata: Metadata) {
    const id = resourceId(rawId);
    await this.requireRead(id, metadata);
    const row = await this.repository.findById(id);
    return { active: row?.status === "ACTIVE" };
  }

  async resolveEmail(input: string, metadata: Metadata) {
    requireEmployeeAuthKey(metadata);
    const email = this.validEmail(input);
    const row = await this.repository.findByEmailBlindIndex(
      this.email.searchIndex(email),
    );
    return { employeeId: row?.status === "ACTIVE" ? row.id : undefined };
  }

  async list(request: ListEmployeesRequest__Output, metadata: Metadata) {
    this.admin(await this.auth.actor(metadata));
    const pagination = listPage(
      request.pagination,
      employeeConfig,
      employeeSortColumns,
      "createdAt",
    );
    if (!pagination) {
      throw employeeError(
        status.INVALID_ARGUMENT,
        "Invalid employee pagination.",
      );
    }
    let filterStatus: EmployeeStatus | undefined;
    if (request.status === "EMPLOYEE_STATUS_ACTIVE") {
      filterStatus = "ACTIVE";
    } else if (request.status === "EMPLOYEE_STATUS_INACTIVE") {
      filterStatus = "INACTIVE";
    } else if (
      request.status !== undefined &&
      request.status !== "EMPLOYEE_STATUS_UNSPECIFIED"
    ) {
      throw employeeError(status.INVALID_ARGUMENT, "Invalid employee status.");
    }
    const search = request.search?.trim() || undefined;
    if (request.search && [...request.search].length > maxListSearchLength) {
      throw employeeError(status.INVALID_ARGUMENT, "Invalid employee search.");
    }
    const { rows, totalItems } = await this.repository.list({
      ...pagination,
      status: filterStatus,
      search,
      emailIndex:
        search && isEmail(search) ? this.email.searchIndex(search) : undefined,
    });
    return {
      employees: rows.map((row) => this.toEmployee(row)),
      pageInfo: {
        page: pagination.page,
        pageSize: pagination.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pagination.pageSize),
      },
    };
  }

  async searchEmployeeIds(search: string, metadata: Metadata) {
    this.admin(await this.auth.actor(metadata));
    return this.repository.searchEmployeeIds(
      nonempty(search, maxListSearchLength),
    );
  }

  async eligibilityWindows(
    request: GetEligibilityWindowsRequest__Output,
    metadata: Metadata,
  ) {
    this.admin(await this.auth.actor(metadata));
    const { dateFrom, dateTo, timezone } = request;
    let today: string;
    try {
      today = calendarInZone(timezone)(new Date());
    } catch {
      throw employeeError(
        status.INVALID_ARGUMENT,
        "Invalid eligibility timezone.",
      );
    }
    if (!isMonthDateRange(dateFrom, dateTo) || dateTo > today) {
      throw employeeError(
        status.INVALID_ARGUMENT,
        "Invalid eligibility date range.",
      );
    }
    const windows = await this.repository.eligibilityWindows(
      dateFrom,
      dateTo,
      timezone,
    );
    return { windows };
  }

  async identities(ids: string[], metadata: Metadata) {
    this.admin(await this.auth.actor(metadata));
    if (ids.length > maxListPageSize) {
      throw employeeError(status.INVALID_ARGUMENT, "Too many employee IDs.");
    }
    const uniqueIds = [...new Set(ids.map(resourceId))];
    return {
      employees: uniqueIds.length
        ? await this.repository.identities(uniqueIds)
        : [],
    };
  }

  async update(request: UpdateEmployeeRequest__Output, metadata: Metadata) {
    const authorization = await this.auth.actor(metadata);
    const actorId = this.admin(authorization);
    const id = resourceId(request.employeeId);
    const { employeeNumber, fullName, email } = request;
    if (
      employeeNumber === undefined &&
      fullName === undefined &&
      email === undefined
    ) {
      throw employeeError(
        status.INVALID_ARGUMENT,
        "Provide at least one employee field.",
      );
    }
    try {
      return await this.repository.transaction(async (connection) => {
        const row = await this.repository.lock(connection, id);
        if (!row || row.deletedAt || row.lifecycleState !== "READY") {
          throw missing();
        }
        const emailValue =
          email === undefined ? undefined : this.validEmail(email);
        const emailIndex =
          emailValue === undefined
            ? row.emailBlindIndex
            : this.email.searchIndex(emailValue);
        if (
          emailValue !== undefined &&
          !emailIndex.equals(row.emailBlindIndex)
        ) {
          await this.auth.checkEmailAvailable(
            emailValue,
            authorization.requestId,
          );
        }
        const next = {
          employeeNumber:
            employeeNumber === undefined
              ? row.employeeNumber
              : nonempty(employeeNumber, 64),
          fullName:
            fullName === undefined ? row.fullName : nonempty(fullName, 160),
          emailEncrypted:
            emailValue === undefined
              ? row.emailEncrypted
              : this.email.encrypt(id, emailValue),
          emailBlindIndex: emailIndex,
        };
        await this.repository.update(connection, id, actorId, next);
        return this.toEmployee({ ...row, ...next });
      });
    } catch (error) {
      if (duplicate(error)) {
        throw conflict();
      }
      throw error;
    }
  }

  async deactivate(rawId: string, metadata: Metadata) {
    const authorization = await this.auth.actor(metadata);
    const actorId = this.admin(authorization);
    const id = resourceId(rawId);
    await this.repository.transaction(async (connection) => {
      const row = await this.repository.lock(connection, id);
      if (!row || row.lifecycleState === "PROVISIONING") {
        throw missing();
      }
      if (!row.deletedAt && row.lifecycleState === "READY") {
        await this.repository.requestDeletion(connection, id, actorId);
      }
    });
    // Complete the deletion once the intent is committed.
    await withoutRequestCancellation(() =>
      this.finishDeletion(id, authorization.requestId),
    );
  }

  async resetPassword(rawId: string, metadata: Metadata) {
    const authorization = await this.auth.actor(metadata);
    this.admin(authorization);
    const id = resourceId(rawId);
    return this.repository.transaction(async (connection) => {
      const row = await this.repository.lock(connection, id);
      if (
        !row ||
        row.deletedAt ||
        row.lifecycleState !== "READY" ||
        row.status !== "ACTIVE"
      ) {
        throw missing();
      }
      const email = this.email.decrypt(row.id, row.emailEncrypted);
      const credentials = await this.auth.resetPassword(
        id,
        authorization.token,
        authorization.requestId,
      );
      return { ...credentials, email };
    });
  }

  private async requireRead(employeeId: string, metadata: Metadata) {
    const { actor } = await this.auth.actor(metadata);
    if (
      actor.role === "ROLE_ADMIN" ||
      (actor.role === "ROLE_EMPLOYEE" && actor.employeeId === employeeId)
    ) {
      return;
    }
    throw employeeError(status.PERMISSION_DENIED, "Permission denied.");
  }

  private admin({ actor }: Authorization): string {
    if (actor.role !== "ROLE_ADMIN") {
      throw employeeError(status.PERMISSION_DENIED, "Permission denied.");
    }
    return actor.userId;
  }

  private validEmail(input: string): string {
    const email = this.email.normalize(nonempty(input, 254));
    if (!isEmail(email)) {
      throw employeeError(status.INVALID_ARGUMENT, "Invalid employee email.");
    }
    return email;
  }

  private toEmployee(
    row: Pick<
      EmployeeRow,
      "id" | "employeeNumber" | "fullName" | "emailEncrypted" | "status"
    >,
  ): Employee {
    return {
      employeeId: row.id,
      employeeNumber: row.employeeNumber,
      fullName: row.fullName,
      email: this.email.decrypt(row.id, row.emailEncrypted),
      status:
        row.status === "ACTIVE"
          ? "EMPLOYEE_STATUS_ACTIVE"
          : "EMPLOYEE_STATUS_INACTIVE",
    };
  }

  private cancelDraft(id: string, requestId?: string) {
    return this.repository.transaction(async (connection) => {
      const row = await this.repository.lock(connection, id);
      if (row && !row.deletedAt && row.lifecycleState === "PROVISIONING") {
        await this.auth.cancel(id, requestId);
        await this.repository.softDelete(connection, id, row.createdBy);
      }
    });
  }

  private finishDeletion(id: string, requestId?: string) {
    return this.repository.transaction(async (connection) => {
      const row = await this.repository.lock(connection, id);
      if (row && !row.deletedAt && row.lifecycleState === "DELETING") {
        await this.auth.deactivate(id, row.updatedBy, requestId);
        await this.repository.softDelete(connection, id, row.updatedBy);
      }
    });
  }

  private async reconcile() {
    if (this.reconciling) {
      return;
    }
    this.reconciling = true;
    try {
      const operations = await this.repository.staleOperations(
        employeeConfig.staleAfterSeconds,
        employeeConfig.reconcileBatchSize,
      );
      for (const { id, lifecycleState } of operations) {
        try {
          if (lifecycleState === "PROVISIONING") {
            await this.cancelDraft(id);
          } else {
            await this.finishDeletion(id);
          }
        } catch {
          this.logger.warn(
            "Employee operation reconciliation will be retried.",
          );
        }
      }
    } catch {
      this.logger.warn(
        "Employee operation reconciliation could not read pending operations.",
      );
    } finally {
      this.reconciling = false;
    }
  }
}
