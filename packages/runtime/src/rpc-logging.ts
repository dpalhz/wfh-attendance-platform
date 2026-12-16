import {
  InterceptingCall,
  status,
  type Interceptor,
  type Requester,
  type StatusObject,
} from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";
import { correlationFields, errorCode, logger } from "./logging";
import { RequestCancelledError } from "./request-context";

// Payload fields whose values never reach a log line, compared without case or underscores.
const redactedFields = new Set([
  "password",
  "currentpassword",
  "newpassword",
  "temporarypassword",
  "accesstoken",
  "refreshtoken",
  "token",
  "authorization",
  // Login accepts an email as the username.
  "username",
  "email",
  "fullname",
  "employeenumber",
  "search",
  "employeesearch",
  "reason",
  "rejectionreason",
  "uploadurl",
  "downloadurl",
]);
const maxDepth = 6;
const maxItems = 20;
const maxString = 200;
let payloads = true;

export function configureRpcLogging(options: { payloads: boolean }) {
  payloads = options.payloads;
}

function redacted(key: string) {
  return redactedFields.has(key.replaceAll("_", "").toLowerCase());
}

/** A log-safe copy of an RPC message: secrets and personal data removed, large values trimmed. */
export function loggablePayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array)
    return `[${value.byteLength} bytes]`;
  if (typeof value === "string")
    return value.length > maxString
      ? `${value.slice(0, maxString)}…(${value.length} chars)`
      : value;
  if (typeof value !== "object") return value;
  if (depth >= maxDepth) return "[…]";
  if (Array.isArray(value)) {
    const items = value
      .slice(0, maxItems)
      .map((item) => loggablePayload(item, depth + 1));
    return value.length > maxItems
      ? [...items, `…${value.length - maxItems} more`]
      : items;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      redacted(key) ? "[redacted]" : loggablePayload(field, depth + 1),
    ]),
  );
}

function statusName(code: number): string {
  return (status as unknown as Record<number, string>)[code] ?? "UNKNOWN";
}

const expectedFailures: readonly number[] = [
  status.CANCELLED,
  status.DEADLINE_EXCEEDED,
  status.INVALID_ARGUMENT,
  status.NOT_FOUND,
  status.ALREADY_EXISTS,
  status.PERMISSION_DENIED,
  status.FAILED_PRECONDITION,
  status.UNAUTHENTICATED,
];

function outcome(code: number) {
  if (code === status.OK) return "info";
  return expectedFailures.includes(code) ? "warn" : "error";
}

/** The status code and a log-safe message for an error a handler raised. */
export function rpcFailure(error: unknown): { code: number; error: string } {
  if (error instanceof RpcException) {
    const body = error.getError();
    const code =
      typeof body === "object" && body && "code" in body
        ? body.code
        : status.UNKNOWN;
    const message =
      typeof body === "object" && body && "message" in body
        ? body.message
        : body;
    return {
      code: typeof code === "number" ? code : status.UNKNOWN,
      error: String(message),
    };
  }
  if (error instanceof RequestCancelledError)
    return { code: error.code, error: error.message };
  // Driver and library messages can quote stored values, so only their type is logged.
  const code = errorCode(error);
  return {
    code: typeof code === "number" && code in status ? code : status.UNKNOWN,
    error: [
      error instanceof Error ? error.constructor.name : typeof error,
      typeof code === "string" ? code : undefined,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** `/wfh.employee.v1.EmployeeService/CheckEligibility` -> `EmployeeService/CheckEligibility` */
export function rpcMethodName(path: string): string {
  const [service = "", method = ""] = path.replace(/^\//, "").split("/");
  return `${service.slice(service.lastIndexOf(".") + 1)}/${method}`;
}

export interface RpcLogEntry {
  direction: "incoming" | "outgoing";
  method: string;
  peer?: string;
  correlation: ReturnType<typeof correlationFields>;
  userId?: string;
  started: number;
  request: unknown;
  responses: unknown[];
  responseCount: number;
}

export function rpcLogEntry(
  direction: RpcLogEntry["direction"],
  method: string,
  correlation: RpcLogEntry["correlation"],
): RpcLogEntry {
  return {
    direction,
    method,
    correlation,
    started: performance.now(),
    request: undefined,
    responses: [],
    responseCount: 0,
  };
}

export function recordRpcResponse(entry: RpcLogEntry, message: unknown) {
  entry.responseCount += 1;
  if (entry.responses.length < maxItems) entry.responses.push(message);
}

export function writeRpcLog(
  entry: RpcLogEntry,
  result: { code: number; error?: string },
) {
  const health = entry.method.endsWith("CheckHealth");
  const level =
    health && result.code === status.OK ? "debug" : outcome(result.code);
  const durationMs = Math.round(performance.now() - entry.started);
  const name = statusName(result.code);
  const response =
    entry.responseCount === 1
      ? entry.responses[0]
      : entry.responseCount > 1
        ? entry.responses
        : undefined;
  logger()[level](
    {
      event: entry.direction === "incoming" ? "rpc.server" : "rpc.client",
      ...entry.correlation,
      direction: entry.direction,
      method: entry.method,
      peer: entry.peer,
      userId: entry.userId,
      status: name,
      durationMs,
      error: result.error,
      ...(payloads && {
        request: loggablePayload(entry.request),
        response:
          result.code === status.OK ? loggablePayload(response) : undefined,
        responseMessages:
          entry.responseCount > 1 ? entry.responseCount : undefined,
      }),
    },
    `${entry.direction === "incoming" ? "IN " : "OUT"} ${entry.method} ${name} ${durationMs}ms`,
  );
}

/** Logs every outgoing call of a client, like a Go UnaryClientInterceptor. */
export const rpcClientLogging: Interceptor = (options, nextCall) => {
  // Network callbacks run outside the request's async context, so capture it now.
  const entry = rpcLogEntry(
    "outgoing",
    rpcMethodName(options.method_definition.path),
    correlationFields(),
  );
  const requester: Requester = {
    start(metadata, _listener, next) {
      // The client span is the one sent in traceparent; the server logs it as its parent.
      const outgoing = /^00-[0-9a-f]{32}-([0-9a-f]{16})-/.exec(
        String(metadata.get("traceparent")[0] ?? ""),
      )?.[1];
      if (outgoing && entry.correlation.spanId) {
        entry.correlation = {
          ...entry.correlation,
          spanId: outgoing,
          parentSpanId: entry.correlation.spanId,
        };
      }
      next(metadata, {
        onReceiveMessage(message: unknown, nextMessage) {
          recordRpcResponse(entry, message);
          nextMessage(message);
        },
        onReceiveStatus(received: StatusObject, nextStatus) {
          writeRpcLog(entry, {
            code: received.code,
            error: received.code === status.OK ? undefined : received.details,
          });
          nextStatus(received);
        },
      });
    },
    sendMessage(message: unknown, next) {
      entry.request = message;
      next(message);
    },
  };
  return new InterceptingCall(nextCall(options), requester);
};
