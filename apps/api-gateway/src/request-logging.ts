import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { requestIdHeader } from "@wfh/contracts";
import pinoHttp from "pino-http";

const requestIdPattern = /^[A-Za-z0-9._-]{1,128}$/;

export function getRequestId(request: IncomingMessage): string {
  return typeof request.id === "string" ? request.id : randomUUID();
}

export function requestLogging(name: string, level: string) {
  return pinoHttp({
    name,
    level,
    genReqId(request, response) {
      const supplied = request.headers[requestIdHeader];
      const requestId =
        typeof supplied === "string" && requestIdPattern.test(supplied)
          ? supplied
          : randomUUID();
      response.setHeader(requestIdHeader, requestId);
      return requestId;
    },
    wrapSerializers: false,
    serializers: {
      req(request: IncomingMessage) {
        return { id: request.id, method: request.method };
      },
      res(response: ServerResponse) {
        return { statusCode: response.statusCode };
      },
      err() {
        return { type: "Error" };
      },
    },
    redact: {
      remove: true,
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "req.body",
        "res.body",
        "password",
        "currentPassword",
        "newPassword",
        "passwordHash",
        "temporaryPassword",
        "accessToken",
        "refreshToken",
        "email",
        "fullName",
        "employeeNumber",
        "uploadUrl",
        "downloadUrl",
      ],
    },
  });
}
