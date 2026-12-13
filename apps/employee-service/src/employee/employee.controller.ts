import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { CreateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/CreateEmployeeRequest";
import type { EmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/EmployeeRequest";
import type { GetEligibilityWindowsRequest__Output } from "@wfh/contracts/generated/employee/v1/GetEligibilityWindowsRequest";
import type { GetEmployeeIdentitiesRequest__Output } from "@wfh/contracts/generated/employee/v1/GetEmployeeIdentitiesRequest";
import type { ListEmployeesRequest__Output } from "@wfh/contracts/generated/employee/v1/ListEmployeesRequest";
import type { SearchEmployeeIdsRequest__Output } from "@wfh/contracts/generated/employee/v1/SearchEmployeeIdsRequest";
import type { ResolveEmployeeEmailRequest__Output } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailRequest";
import type { UpdateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/UpdateEmployeeRequest";
import { bufferCount, concatMap, from, map } from "rxjs";
import { employeeConfig, serviceConfig } from "../config";
import { EmployeeService } from "./employee.service";

@Controller()
export class EmployeeController {
  constructor(private readonly employees: EmployeeService) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "CreateEmployee")
  create(request: CreateEmployeeRequest__Output, metadata: Metadata) {
    return this.employees.create(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEmployee")
  get(request: EmployeeRequest__Output, metadata: Metadata) {
    return this.employees.get(request.employeeId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListEmployees")
  list(request: ListEmployeesRequest__Output, metadata: Metadata) {
    return this.employees.list(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "SearchEmployeeIds")
  searchIds(request: SearchEmployeeIdsRequest__Output, metadata: Metadata) {
    return from(
      this.employees.searchEmployeeIds(request.search, metadata),
    ).pipe(
      concatMap((rows) => from(rows)),
      bufferCount(employeeConfig.maxPageSize),
      map((rows) => ({ employeeIds: rows.map(({ id }) => id) })),
    );
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEligibilityWindows")
  getEligibilityWindows(
    request: GetEligibilityWindowsRequest__Output,
    metadata: Metadata,
  ) {
    return this.employees.eligibilityWindows(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEmployeeIdentities")
  getIdentities(
    request: GetEmployeeIdentitiesRequest__Output,
    metadata: Metadata,
  ) {
    return this.employees.identities(request.employeeIds, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "UpdateEmployee")
  update(request: UpdateEmployeeRequest__Output, metadata: Metadata) {
    return this.employees.update(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "DeactivateEmployee")
  async deactivate(request: EmployeeRequest__Output, metadata: Metadata) {
    await this.employees.deactivate(request.employeeId, metadata);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResetPassword")
  resetPassword(request: EmployeeRequest__Output, metadata: Metadata) {
    return this.employees.resetPassword(request.employeeId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "CheckEligibility")
  eligibility(request: EmployeeRequest__Output, metadata: Metadata) {
    return this.employees.eligibility(request.employeeId, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveEmployeeEmail")
  resolveEmail(
    request: ResolveEmployeeEmailRequest__Output,
    metadata: Metadata,
  ) {
    return this.employees.resolveEmail(request.email, metadata);
  }
}
