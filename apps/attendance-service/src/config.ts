import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";

const config = loadConfig(__dirname);

export const serviceConfig = readGrpcServiceConfig(config, "attendance");

export const attendanceConfig = {
  rpcTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  timezone: config.required("attendance", "timezone"),
  defaultPageSize: config.positiveInteger("pagination", "default_page_size"),
  maxPageSize: config.positiveInteger("pagination", "max_page_size"),
  grpcTarget(service: "auth" | "employee" | "storage") {
    return config.required("grpc_clients", service);
  },
};

if (attendanceConfig.defaultPageSize > attendanceConfig.maxPageSize) {
  throw new Error("[pagination] default_page_size cannot exceed max_page_size");
}
