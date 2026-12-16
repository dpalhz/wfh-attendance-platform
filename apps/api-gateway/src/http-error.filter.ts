import { Metadata, status } from "@grpc/grpc-js";
import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import { RequestCancelledError } from "@wfh/runtime";
import { requestIdHeader } from "@wfh/contracts";
import type { Request, Response } from "express";
import { getRequestId } from "./request-logging";

const grpcToHttp: Partial<Record<status, HttpStatus>> = {
  [status.INVALID_ARGUMENT]: HttpStatus.BAD_REQUEST,
  [status.UNAUTHENTICATED]: HttpStatus.UNAUTHORIZED,
  [status.PERMISSION_DENIED]: HttpStatus.FORBIDDEN,
  [status.NOT_FOUND]: HttpStatus.NOT_FOUND,
  [status.ALREADY_EXISTS]: HttpStatus.CONFLICT,
  [status.FAILED_PRECONDITION]: HttpStatus.CONFLICT,
  [status.ABORTED]: HttpStatus.CONFLICT,
  [status.RESOURCE_EXHAUSTED]: HttpStatus.TOO_MANY_REQUESTS,
  [status.UNIMPLEMENTED]: HttpStatus.NOT_IMPLEMENTED,
  [status.UNAVAILABLE]: HttpStatus.SERVICE_UNAVAILABLE,
  [status.DEADLINE_EXCEEDED]: HttpStatus.GATEWAY_TIMEOUT,
};

const messages: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: "Invalid request.",
  [HttpStatus.UNAUTHORIZED]: "Authentication required.",
  [HttpStatus.FORBIDDEN]: "Access denied.",
  [HttpStatus.NOT_FOUND]: "Resource not found.",
  [HttpStatus.CONFLICT]: "Request conflicts with the current resource state.",
  [HttpStatus.TOO_MANY_REQUESTS]: "Request limit reached.",
  [HttpStatus.NOT_IMPLEMENTED]: "Operation not implemented.",
  [HttpStatus.SERVICE_UNAVAILABLE]: "Service temporarily unavailable.",
  [HttpStatus.GATEWAY_TIMEOUT]: "Service did not respond in time.",
};

function resolveError(error: unknown) {
  if (error instanceof RequestCancelledError) {
    return {
      httpStatus:
        error.code === status.DEADLINE_EXCEEDED
          ? HttpStatus.GATEWAY_TIMEOUT
          : 499,
      code: status[error.code],
    };
  }

  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "number" &&
    "metadata" in error &&
    error.metadata instanceof Metadata
  ) {
    const httpStatus =
      grpcToHttp[error.code as status] ?? HttpStatus.INTERNAL_SERVER_ERROR;
    return { httpStatus, code: status[error.code] ?? "INTERNAL" };
  }

  const httpStatus =
    error instanceof HttpException
      ? error.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
  return { httpStatus, code: HttpStatus[httpStatus] ?? "HTTP_ERROR" };
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    if (response.destroyed) return;

    const requestId = getRequestId(request);
    const { httpStatus, code } = resolveError(error);

    if (response.headersSent) {
      response.end();
      return;
    }

    response.setHeader(requestIdHeader, requestId);
    response.status(httpStatus).json({
      requestId,
      code,
      message: messages[httpStatus] ?? "Request failed.",
    });
  }
}
