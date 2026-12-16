import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { requestIdHeader, requestIdPattern } from "@wfh/contracts";
import {
  configureLogging,
  correlationFields,
  type RequestContext,
} from "@wfh/runtime";
import pinoHttp from "pino-http";

export function getRequestId(request: IncomingMessage): string {
  return typeof request.id === "string" ? request.id : randomUUID();
}

const contexts = new WeakMap<IncomingMessage, RequestContext>();

export function rememberRequestContext(
  request: IncomingMessage,
  context: RequestContext,
) {
  contexts.set(request, context);
}

function requestFields(request: IncomingMessage) {
  return { requestId: request.id, ...correlationFields(contexts.get(request)) };
}

export function requestLogging(name: string, level: string) {
  return pinoHttp({
    logger: configureLogging(name, level),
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
    customAttributeKeys: { responseTime: "durationMs" },
    serializers: {
      req(request: IncomingMessage) {
        return {
          method: request.method,
          path: request.url?.split("?")[0],
        };
      },
      res(response: ServerResponse) {
        return { statusCode: response.statusCode };
      },
      err() {
        return { type: "Error" };
      },
    },
    customSuccessObject: (request, _response, value: object) => ({
      event: "http.request",
      ...value,
      ...requestFields(request),
    }),
    customErrorObject: (request, _response, _error, value: object) => ({
      event: "http.request",
      ...value,
      ...requestFields(request),
    }),
    customSuccessMessage: (request, response) =>
      `${request.method} ${request.url?.split("?")[0]} ${response.statusCode}`,
    customErrorMessage: (request, response) =>
      `${request.method} ${request.url?.split("?")[0]} ${response.statusCode}`,
  });
}
