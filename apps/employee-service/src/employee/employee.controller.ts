import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { CreateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/CreateEmployeeRequest";
import type { EmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/EmployeeRequest";
import type { ListEmployeesRequest__Output } from "@wfh/contracts/generated/employee/v1/ListEmployeesRequest";
import type { ResolveEmployeeEmailRequest__Output } from "@wfh/contracts/generated/employee/v1/ResolveEmployeeEmailRequest";
import type { UpdateEmployeeRequest__Output } from "@wfh/contracts/generated/employee/v1/UpdateEmployeeRequest";
import { serviceConfig } from "../config";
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
