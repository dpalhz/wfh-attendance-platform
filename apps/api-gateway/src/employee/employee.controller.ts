import { randomUUID } from "node:crypto";
import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { uuidPattern } from "@wfh/contracts";
import type { Employee__Output } from "@wfh/contracts/generated/employee/v1/Employee";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { EmployeeClient } from "./employee-client";
import {
  CreateEmployeeDto,
  ListEmployeesDto,
  UpdateEmployeeDto,
} from "./employee.dto";

function employeeResponse(employee: Employee__Output | null | undefined) {
  if (
    !employee?.employeeId ||
    (employee.status !== "EMPLOYEE_STATUS_ACTIVE" &&
      employee.status !== "EMPLOYEE_STATUS_INACTIVE")
  ) {
    throw new BadGatewayException();
  }
  return {
    employeeId: employee.employeeId,
    employeeNumber: employee.employeeNumber,
    fullName: employee.fullName,
    email: employee.email,
    status:
      employee.status === "EMPLOYEE_STATUS_ACTIVE" ? "ACTIVE" : "INACTIVE",
  };
}

@Controller("employees")
export class EmployeeController {
  constructor(private readonly employees: EmployeeClient) {}

  @Post()
  @Permissions("employee.create")
  async create(
    @Body() dto: CreateEmployeeDto,
    @Headers("idempotency-key") suppliedKey: string | undefined,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const operationId = suppliedKey ?? randomUUID();
    if (!uuidPattern.test(operationId)) {
      throw new BadRequestException();
    }
    response.setHeader("Idempotency-Key", operationId.toLowerCase());
    response.setHeader("Cache-Control", "no-store");
    const result = await this.employees.create(
      { ...dto, operationId },
      request,
    );
    if (
      !result.credentials?.userId ||
      !result.credentials.username ||
      !result.credentials.temporaryPassword
    ) {
      throw new BadGatewayException();
    }
    return {
      employee: employeeResponse(result.employee),
      credentials: result.credentials,
    };
  }

  @Get()
  @Permissions("employee.read")
  async list(
    @Query() query: ListEmployeesDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.employees.list(
      {
        pagination: { page: query.page, pageSize: query.pageSize },
        status: query.status ? `EMPLOYEE_STATUS_${query.status}` : undefined,
        search: query.search,
      },
      request,
    );
    if (!result.pageInfo) {
      throw new BadGatewayException();
    }
    return {
      data: result.employees.map(employeeResponse),
      meta: result.pageInfo,
    };
  }

  @Get("me")
  @Permissions("employee.read.self")
  async me(@Req() request: AuthenticatedRequest) {
    const employeeId = request.auth.user.employeeId;
    if (!employeeId) {
      throw new ForbiddenException();
    }
    return employeeResponse(await this.employees.get(employeeId, request));
  }

  @Get(":id")
  @Permissions("employee.read")
  async get(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return employeeResponse(await this.employees.get(id, request));
  }

  @Patch(":id")
  @Permissions("employee.update")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return employeeResponse(
      await this.employees.update({ ...dto, employeeId: id }, request),
    );
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Permissions("employee.delete")
  async deactivate(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.employees.deactivate(id, request);
  }
}
