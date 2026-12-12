import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";

export const serviceConfig = readGrpcServiceConfig(
  loadConfig(__dirname),
  "attendance",
);
