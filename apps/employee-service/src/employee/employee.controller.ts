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
  create(request: CreateEmployeeRequest__Output) {
    return this.employees.create(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEmployee")
  get(request: EmployeeRequest__Output) {
    return this.employees.get(request.employeeId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListEmployees")
  list(request: ListEmployeesRequest__Output) {
    return this.employees.list(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "SearchEmployeeIds")
  searchIds(request: SearchEmployeeIdsRequest__Output) {
    return from(this.employees.searchEmployeeIds(request.search)).pipe(
      concatMap((rows) => from(rows)),
      bufferCount(employeeConfig.maxPageSize),
      map((rows) => ({ employeeIds: rows.map(({ id }) => id) })),
    );
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEligibilityWindows")
  getEligibilityWindows(request: GetEligibilityWindowsRequest__Output) {
    return this.employees.eligibilityWindows(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "GetEmployeeIdentities")
  getIdentities(request: GetEmployeeIdentitiesRequest__Output) {
    return this.employees.identities(request.employeeIds);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "UpdateEmployee")
  update(request: UpdateEmployeeRequest__Output) {
    return this.employees.update(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "DeactivateEmployee")
  async deactivate(request: EmployeeRequest__Output) {
    await this.employees.deactivate(request.employeeId);
    return {};
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResetPassword")
  resetPassword(request: EmployeeRequest__Output) {
    return this.employees.resetPassword(request.employeeId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "CheckEligibility")
  eligibility(request: EmployeeRequest__Output) {
    return this.employees.eligibility(request.employeeId);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveEmployeeEmail")
  resolveEmail(request: ResolveEmployeeEmailRequest__Output) {
    return this.employees.resolveEmail(request.email);
  }
}
