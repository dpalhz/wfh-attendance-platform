import { status } from "@grpc/grpc-js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  correlationFields,
  createRequestContext,
  logger,
  RequestCancelledError,
  withRequestContext,
} from "@wfh/runtime";
import { gatewayConfig } from "./config";
import { getRequestId, rememberRequestContext } from "./request-logging";

export function requestCancellation(
  incoming: IncomingMessage,
  response: ServerResponse,
  next: () => void,
) {
  const controller = new AbortController();
  const deadline = Date.now() + gatewayConfig.requestTimeoutMs;
  const request = createRequestContext({
    requestId: getRequestId(incoming),
    traceparent: incoming.headers.traceparent,
    tracestate: incoming.headers.tracestate,
    signal: controller.signal,
    deadline,
  });
  rememberRequestContext(incoming, request);
  const timer = setTimeout(() => {
    controller.abort(new RequestCancelledError(status.DEADLINE_EXCEEDED));
    logger().warn(
      {
        event: "http.deadline_exceeded",
        timeoutMs: gatewayConfig.requestTimeoutMs,
        ...correlationFields(request),
      },
      "Request deadline exceeded; cancelling downstream calls.",
    );
  }, gatewayConfig.requestTimeoutMs).unref();
  const finish = () => {
    clearTimeout(timer);
    response.off("close", close);
  };
  const close = () => {
    clearTimeout(timer);
    response.off("finish", finish);
    if (!response.writableFinished && !controller.signal.aborted) {
      controller.abort(new RequestCancelledError());
      logger().warn(
        { event: "http.client_disconnected", ...correlationFields(request) },
        "Client disconnected; cancelling downstream calls.",
      );
    }
  };
  response.once("close", close);
  response.once("finish", finish);
  if (response.destroyed) close();

  withRequestContext(request, next);
}
