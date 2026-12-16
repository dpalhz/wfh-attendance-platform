import { maxListPageSize } from "@wfh/contracts";
import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";

const config = loadConfig(__dirname);

export const serviceConfig = readGrpcServiceConfig(config, "employee");

export const employeeConfig = {
  authTarget: config.required("grpc_clients", "auth"),
  rpcTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  dbPasswordEnv: config.required("database", "password_env"),
  emailEncryptionKeyEnv: config.required("privacy", "email_encryption_key_env"),
  emailBlindIndexKeyEnv: config.required(
    "privacy",
    "email_blind_index_key_env",
  ),
  defaultPageSize: config.positiveInteger("pagination", "default_page_size"),
  maxPageSize: config.positiveInteger(
    "pagination",
    "max_page_size",
    maxListPageSize,
  ),
  recoveryTimeoutMs: config.positiveInteger(
    "provisioning",
    "recovery_timeout_ms",
  ),
  reconcileIntervalMs:
    config.positiveInteger(
      "provisioning",
      "reconcile_interval_seconds",
      2_147_483,
    ) * 1000,
  staleAfterSeconds: config.positiveInteger(
    "provisioning",
    "stale_after_seconds",
  ),
  reconcileBatchSize: config.positiveInteger(
    "provisioning",
    "reconcile_batch_size",
  ),
};

if (employeeConfig.defaultPageSize > employeeConfig.maxPageSize) {
  throw new Error("[pagination] default_page_size cannot exceed max_page_size");
}
