import type { IncomingMessage, ServerResponse } from "node:http";
import { RequestCancelledError, withRequestCancellation } from "@wfh/runtime";

export function requestCancellation(
  _request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
) {
  const controller = new AbortController();
  const finish = () => response.off("close", close);
  const close = () => {
    response.off("finish", finish);
    if (!response.writableFinished) {
      controller.abort(new RequestCancelledError());
    }
  };
  response.once("close", close);
  response.once("finish", finish);
  if (response.destroyed) close();
  withRequestCancellation(controller.signal, next);
}
