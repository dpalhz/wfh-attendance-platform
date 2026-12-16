import { loadConfig } from "@wfh/runtime";
import type { ServiceName } from "@wfh/contracts";
import { serialize } from "cookie";
import type { CookieOptions } from "express";

const config = loadConfig(__dirname);
const sameSite = config.required("auth", "same_site");
const secureCookie = config.boolean("auth", "secure_cookie");
const cookieName = config.required("auth", "refresh_cookie_name");
const cookiePath = config.required("auth", "refresh_cookie_path");

if (sameSite !== "strict" && sameSite !== "lax" && sameSite !== "none") {
  throw new Error("[auth] same_site must be strict, lax, or none");
}
if (sameSite === "none" && !secureCookie) {
  throw new Error("[auth] secure_cookie must be true when same_site is none");
}
serialize(cookieName, "", { path: cookiePath });

export const gatewayConfig = {
  serviceName: config.required("app", "service_name"),
  host: config.required("http", "host"),
  port: config.positiveInteger("http", "port", 65535),
  requestTimeoutMs: config.positiveInteger(
    "http",
    "request_timeout_ms",
    30_000,
  ),
  logLevel: config.required("logging", "level"),
  rpcPayloads: config.boolean("logging", "rpc_payloads"),
  webOrigin: config.required("auth", "web_origin"),
  refreshCookie: {
    name: cookieName,
    options: {
      httpOnly: true,
      sameSite,
      secure: secureCookie,
      path: cookiePath,
    } satisfies CookieOptions,
  },
  loginThrottle: {
    limit: config.positiveInteger("auth", "login_rate_limit"),
    ttl:
      config.positiveInteger("auth", "login_rate_window_seconds", 2_147_483) *
      1000,
  },
  grpcTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  grpcTarget(service: ServiceName) {
    return config.required("grpc_clients", service);
  },
};
