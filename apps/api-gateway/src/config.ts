import { loadConfig } from "@wfh/runtime";
import type { ServiceName } from "@wfh/contracts";

const config = loadConfig(__dirname);

export const gatewayConfig = {
  host: config.required("http", "host"),
  port: config.positiveInteger("http", "port", 65535),
  logLevel: config.required("logging", "level"),
  grpcTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  grpcTarget(service: ServiceName) {
    return config.required("grpc_clients", service);
  },
};
