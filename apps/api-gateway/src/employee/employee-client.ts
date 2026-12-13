import { Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  authorizationHeader,
  grpcServices,
  requestIdHeader,
} from "@wfh/contracts";
import type { EmployeeCredentials__Output } from "@wfh/contracts/generated/auth/v1/EmployeeCredentials";
import type { CreateEmployeeRequest } from "@wfh/contracts/generated/employee/v1/CreateEmployeeRequest";
import type { CreateEmployeeResponse__Output } from "@wfh/contracts/generated/employee/v1/CreateEmployeeResponse";
import type { Employee__Output } from "@wfh/contracts/generated/employee/v1/Employee";
import type { EmployeeRequest } from "@wfh/contracts/generated/employee/v1/EmployeeRequest";
import type { GetEligibilityWindowsRequest } from "@wfh/contracts/generated/employee/v1/GetEligibilityWindowsRequest";
import type { GetEligibilityWindowsResponse__Output } from "@wfh/contracts/generated/employee/v1/GetEligibilityWindowsResponse";
import type { GetEmployeeIdentitiesRequest } from "@wfh/contracts/generated/employee/v1/GetEmployeeIdentitiesRequest";
import type { GetEmployeeIdentitiesResponse__Output } from "@wfh/contracts/generated/employee/v1/GetEmployeeIdentitiesResponse";
import type { ListEmployeesRequest } from "@wfh/contracts/generated/employee/v1/ListEmployeesRequest";
import type { ListEmployeesResponse__Output } from "@wfh/contracts/generated/employee/v1/ListEmployeesResponse";
import type { UpdateEmployeeRequest } from "@wfh/contracts/generated/employee/v1/UpdateEmployeeRequest";
import { firstValueFrom, type Observable } from "rxjs";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { gatewayConfig } from "../config";
import { getRequestId } from "../request-logging";

interface EmployeeRpc {
  getEmployeeIdentities(
    input: GetEmployeeIdentitiesRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<GetEmployeeIdentitiesResponse__Output>;
  createEmployee(
    request: CreateEmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<CreateEmployeeResponse__Output>;
  getEmployee(
    request: EmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Employee__Output>;
  listEmployees(
    request: ListEmployeesRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<ListEmployeesResponse__Output>;
  getEligibilityWindows(
    request: GetEligibilityWindowsRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<GetEligibilityWindowsResponse__Output>;
  updateEmployee(
    request: UpdateEmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<Employee__Output>;
  deactivateEmployee(
    request: EmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<unknown>;
  resetPassword(
    request: EmployeeRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<EmployeeCredentials__Output>;
}

@Injectable()
export class EmployeeClient {
  constructor(@Inject("employee") private readonly client: ClientGrpc) {}

  create(input: CreateEmployeeRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.createEmployee(input, metadata, options),
    );
  }

  get(employeeId: string, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.getEmployee({ employeeId }, metadata, options),
    );
  }

  list(input: ListEmployeesRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.listEmployees(input, metadata, options),
    );
  }

  eligibilityWindows(
    input: GetEligibilityWindowsRequest,
    request: AuthenticatedRequest,
  ) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.getEligibilityWindows(input, metadata, options),
    );
  }

  identities(employeeIds: string[], request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.getEmployeeIdentities({ employeeIds }, metadata, options),
    );
  }

  update(input: UpdateEmployeeRequest, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.updateEmployee(input, metadata, options),
    );
  }

  deactivate(employeeId: string, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.deactivateEmployee({ employeeId }, metadata, options),
    );
  }

  resetPassword(employeeId: string, request: AuthenticatedRequest) {
    return this.invoke(request, (rpc, metadata, options) =>
      rpc.resetPassword({ employeeId }, metadata, options),
    );
  }

  private invoke<T>(
    request: AuthenticatedRequest,
    call: (
      rpc: EmployeeRpc,
      metadata: Metadata,
      options: CallOptions,
    ) => Observable<T>,
  ): Promise<T> {
    const rpc = this.client.getService<EmployeeRpc>(
      grpcServices.employee.service,
    );
    const metadata = new Metadata();
    metadata.set(requestIdHeader, getRequestId(request));
    metadata.set(authorizationHeader, `Bearer ${request.auth.accessToken}`);
    return firstValueFrom(
      call(rpc, metadata, {
        deadline: Date.now() + gatewayConfig.grpcTimeoutMs,
      }),
    );
  }
}
