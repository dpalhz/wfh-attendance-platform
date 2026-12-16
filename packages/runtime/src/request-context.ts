import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import { Metadata, status, type CallOptions } from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";
import { requestIdHeader, requestIdPattern } from "@wfh/contracts";
import { defer, firstValueFrom, Observable, takeUntil } from "rxjs";

export const internalIdentityHeader = "x-wfh-identity";

export type RequestIdentity = {
  userId: string;
  mustChangePassword: boolean;
  sessionId?: string;
  sessionVersion?: number;
} & (
  | { role: "ROLE_ADMIN"; employeeId?: string }
  | { role: "ROLE_EMPLOYEE"; employeeId: string }
);

interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  flags: string;
  traceState?: string;
}

export interface RequestContext {
  requestId: string;
  tracing: TraceContext;
  execution: { signal: AbortSignal; deadline: number };
  authentication?: { identity: RequestIdentity; token: string };
}

const requests = new AsyncLocalStorage<RequestContext>();
const traceParentPattern = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const traceStateMember =
  /^([a-z][a-z0-9_*/-]{0,255}|[a-z0-9][a-z0-9_*/-]{0,240}@[a-z][a-z0-9_*/-]{0,13})=([\x20-\x2b\x2d-\x3c\x3e-\x7e]{0,255}[\x21-\x2b\x2d-\x3c\x3e-\x7e])$/;

export class RequestCancelledError extends Error {
  constructor(
    readonly code:
      status.CANCELLED | status.DEADLINE_EXCEEDED = status.CANCELLED,
  ) {
    super(
      code === status.DEADLINE_EXCEEDED
        ? "Request deadline exceeded."
        : "Request cancelled.",
    );
  }
}

function identifier(bytes: number): string {
  const value = randomBytes(bytes).toString("hex");
  return /^0+$/.test(value) ? identifier(bytes) : value;
}

function validTraceState(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 512) return;
  const members = value
    .split(",")
    .map((member) => member.trim())
    .filter(Boolean);
  const keys = members.map((member) => traceStateMember.exec(member)?.[1]);
  if (
    keys.length &&
    keys.length <= 32 &&
    keys.every(Boolean) &&
    new Set(keys).size === keys.length
  ) {
    return members.join(",");
  }
}

export function createRequestContext(input: {
  requestId: unknown;
  traceparent?: unknown;
  tracestate?: unknown;
  signal: AbortSignal;
  deadline: number;
}): RequestContext {
  const parent =
    typeof input.traceparent === "string"
      ? traceParentPattern.exec(input.traceparent)
      : null;
  const validParent =
    parent && !/^0+$/.test(parent[1]) && !/^0+$/.test(parent[2]);
  return {
    requestId:
      typeof input.requestId === "string" &&
      requestIdPattern.test(input.requestId)
        ? input.requestId
        : randomUUID(),
    tracing: {
      traceId: validParent ? parent[1] : identifier(16),
      spanId: identifier(8),
      parentSpanId: validParent ? parent[2] : undefined,
      flags: validParent ? parent[3] : "00",
      traceState: validParent ? validTraceState(input.tracestate) : undefined,
    },
    execution: { signal: input.signal, deadline: input.deadline },
  };
}

export function withRequestContext<T>(
  request: RequestContext,
  work: () => T,
): T {
  return requests.run(request, work);
}

export function requestContext(): RequestContext | undefined {
  return requests.getStore();
}

export function setRequestIdentity(identity: RequestIdentity, token: string) {
  const request = requestContext();
  if (!request) throw new Error("Missing request context.");
  request.authentication = { identity, token };
}

export function requireRequestIdentity(): RequestIdentity {
  const actor = requestContext()?.authentication?.identity;
  if (!actor)
    throw new RpcException({
      code: status.UNAUTHENTICATED,
      message: "Authentication required.",
    });
  return actor;
}

export function requestSignal(): AbortSignal | undefined {
  return requestContext()?.execution.signal;
}

export function remainingRequestTime(): number {
  return Math.max(
    0,
    (requestContext()?.execution.deadline ?? Infinity) - Date.now(),
  );
}

export function throwIfRequestCancelled() {
  requestSignal()?.throwIfAborted();
  if (remainingRequestTime() === 0)
    throw new RequestCancelledError(status.DEADLINE_EXCEEDED);
}

export async function withRecoveryContext<T>(
  timeoutMs: number,
  work: () => Promise<T>,
): Promise<T> {
  const parent = requestContext();
  const controller = new AbortController();
  const deadline = Date.now() + timeoutMs;
  const timer = setTimeout(
    () => controller.abort(new RequestCancelledError(status.DEADLINE_EXCEEDED)),
    timeoutMs,
  ).unref();
  const current = createRequestContext({
    requestId: parent?.requestId,
    traceparent: parent ? traceparent(parent.tracing) : undefined,
    tracestate: parent?.tracing.traceState,
    signal: controller.signal,
    deadline,
  });
  try {
    return await withRequestContext(current, work);
  } finally {
    clearTimeout(timer);
  }
}

function traceparent(trace: TraceContext, spanId = trace.spanId) {
  return `00-${trace.traceId}-${spanId}-${trace.flags}`;
}

function outgoingMetadata(request: RequestContext | undefined): Metadata {
  const metadata = new Metadata();
  if (!request) return metadata;
  metadata.set(requestIdHeader, request.requestId);
  metadata.set("traceparent", traceparent(request.tracing, identifier(8)));
  if (request.tracing.traceState)
    metadata.set("tracestate", request.tracing.traceState);
  if (request.authentication)
    metadata.set(internalIdentityHeader, request.authentication.token);
  return metadata;
}

export function callGrpc<T>(
  timeoutMs: number,
  call: (options: CallOptions, metadata: Metadata) => Observable<T>,
): Promise<T> {
  const request = requestContext();
  const deadline = Math.min(
    Date.now() + timeoutMs,
    request?.execution.deadline ?? Infinity,
  );
  const result = defer(() => {
    throwIfRequestCancelled();
    return call({ deadline }, outgoingMetadata(request));
  });
  const signal = request?.execution.signal;
  if (!signal) return firstValueFrom(result);

  const cancelled = new Observable<never>((subscriber) => {
    const abort = () => subscriber.error(signal.reason);
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    return () => signal.removeEventListener("abort", abort);
  });
  // Unsubscribing from a Nest gRPC observable cancels its active call.
  return firstValueFrom(result.pipe(takeUntil(cancelled)));
}
