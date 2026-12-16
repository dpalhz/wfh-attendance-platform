import type { LoggerService } from "@nestjs/common";
import pino, { type Logger } from "pino";
import { requestContext, type RequestContext } from "./request-context";

// Values that must never reach a log line, wherever they appear in a log object.
const sensitivePaths = [
  "authorization",
  "cookie",
  "password",
  "currentPassword",
  "newPassword",
  "passwordHash",
  "temporaryPassword",
  "accessToken",
  "refreshToken",
  "token",
  "username",
  "email",
  "fullName",
  "employeeNumber",
  "uploadUrl",
  "downloadUrl",
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  "req.body",
  "res.body",
];

export function correlationFields(
  context: RequestContext | undefined = requestContext(),
) {
  if (!context) return {};
  return {
    requestId: context.requestId,
    traceId: context.tracing.traceId,
    spanId: context.tracing.spanId,
    parentSpanId: context.tracing.parentSpanId,
  };
}

let root: Logger = createLogger("wfh", "info");

/** Creates the process logger; every line carries the current request's correlation IDs. */
export function createLogger(service: string, level: string): Logger {
  return pino({
    level,
    base: { service },
    messageKey: "message",
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
    // Lines that already name their request keep their own IDs.
    mixin: (merge) => ("requestId" in merge ? {} : correlationFields()),
    redact: { paths: sensitivePaths, remove: true },
  });
}

export function configureLogging(service: string, level: string): Logger {
  root = createLogger(service, level);
  return root;
}

export function logger(): Logger {
  return root;
}

export function errorCode(error: unknown): string | number | undefined {
  if (typeof error !== "object" || !error) return;
  const code: unknown =
    "code" in error
      ? error.code
      : "getError" in error && typeof error.getError === "function"
        ? (error.getError() as { code?: unknown } | undefined)?.code
        : undefined;
  return typeof code === "string" || typeof code === "number"
    ? code
    : undefined;
}

/** Routes Nest's own and `new Logger()` output through the process logger. */
export class StructuredNestLogger implements LoggerService {
  log(message: unknown, ...rest: unknown[]) {
    this.write("info", message, rest);
  }

  error(message: unknown, ...rest: unknown[]) {
    this.write("error", message, rest);
  }

  warn(message: unknown, ...rest: unknown[]) {
    this.write("warn", message, rest);
  }

  debug(message: unknown, ...rest: unknown[]) {
    this.write("debug", message, rest);
  }

  verbose(message: unknown, ...rest: unknown[]) {
    this.write("trace", message, rest);
  }

  fatal(message: unknown, ...rest: unknown[]) {
    this.write("fatal", message, rest);
  }

  private write(
    level: "trace" | "debug" | "info" | "warn" | "error" | "fatal",
    message: unknown,
    rest: unknown[],
  ) {
    // Nest passes the logger context last, and a stack before it for errors.
    const context = typeof rest.at(-1) === "string" ? rest.at(-1) : undefined;
    const stack =
      level === "error" && rest.length === 2 && typeof rest[0] === "string"
        ? rest[0]
        : undefined;
    if (typeof message === "object" && message && !(message instanceof Error)) {
      root[level]({ context, ...message });
      return;
    }
    if (message instanceof Error) {
      root[level]({ context, err: message }, message.message);
      return;
    }
    root[level]({ context, stack }, String(message));
  }
}
