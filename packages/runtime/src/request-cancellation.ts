import { AsyncLocalStorage } from "node:async_hooks";
import { status, type CallOptions } from "@grpc/grpc-js";
import { defer, firstValueFrom, Observable, takeUntil } from "rxjs";

interface RequestCancellation {
  signal: AbortSignal;
  deadline: number;
}

const requests = new AsyncLocalStorage<RequestCancellation | undefined>();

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

export function withRequestCancellation<T>(
  signal: AbortSignal,
  work: () => T,
  deadline = Infinity,
): T {
  return requests.run({ signal, deadline }, work);
}

export function withoutRequestCancellation<T>(work: () => T): T {
  return requests.run(undefined, work);
}

export function requestSignal(): AbortSignal | undefined {
  return requests.getStore()?.signal;
}

export function throwIfRequestCancelled() {
  const request = requests.getStore();
  request?.signal.throwIfAborted();
  if (request && Date.now() >= request.deadline) {
    throw new RequestCancelledError(status.DEADLINE_EXCEEDED);
  }
}

export function callGrpc<T>(
  timeoutMs: number,
  call: (options: CallOptions) => Observable<T>,
): Promise<T> {
  const request = requests.getStore();
  const deadline = Math.min(
    Date.now() + timeoutMs,
    request?.deadline ?? Infinity,
  );
  const result = defer(() => {
    throwIfRequestCancelled();
    return call({ deadline });
  });
  if (!request) return firstValueFrom(result);

  const { signal } = request;
  const cancelled = new Observable<never>((subscriber) => {
    const abort = () => subscriber.error(signal.reason);
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    return () => signal.removeEventListener("abort", abort);
  });
  // Unsubscribing from a Nest gRPC client observable cancels its active call.
  return firstValueFrom(result.pipe(takeUntil(cancelled)));
}
