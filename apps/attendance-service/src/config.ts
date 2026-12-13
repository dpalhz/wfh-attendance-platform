import { maxListPageSize } from "@wfh/contracts";
import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";

const config = loadConfig(__dirname);
const rateWeekdays = config
  .required("schedule", "rate_weekdays")
  .split(",")
  .map((day) => Number(day.trim()));

if (
  rateWeekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7) ||
  new Set(rateWeekdays).size !== rateWeekdays.length
) {
  throw new Error(
    "[schedule] rate_weekdays must contain distinct ISO weekdays (1–7)",
  );
}

export const serviceConfig = readGrpcServiceConfig(config, "attendance");

export const attendanceConfig = {
  rpcTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  timezone: config.required("attendance", "timezone"),
  defaultPageSize: config.positiveInteger("pagination", "default_page_size"),
  maxPageSize: config.positiveInteger(
    "pagination",
    "max_page_size",
    maxListPageSize,
  ),
  grpcTarget(service: "auth" | "employee" | "storage") {
    return config.required("grpc_clients", service);
  },
};

export const scheduleConfig = {
  rateWeekdays: rateWeekdays.sort((a, b) => a - b),
};

if (attendanceConfig.defaultPageSize > attendanceConfig.maxPageSize) {
  throw new Error("[pagination] default_page_size cannot exceed max_page_size");
}
