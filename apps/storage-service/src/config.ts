import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";
import { correctionEvidenceMaxBytes } from "@wfh/contracts";

const config = loadConfig(__dirname);
const maxPresignTtlSeconds = 300;

export const serviceConfig = readGrpcServiceConfig(config, "storage");

function endpoint(key: string): string {
  const url = new URL(config.required("storage", key));
  if (
    !/^https?:$/.test(url.protocol) ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error(`Set [storage] ${key} to an HTTP or HTTPS origin`);
  }
  return url.origin;
}

export const storageConfig = {
  authTarget: config.required("grpc_clients", "auth"),
  authTimeoutMs: config.positiveInteger("grpc_clients", "timeout_ms"),
  attendanceTarget: config.required("grpc_clients", "attendance"),
  internalEndpoint: endpoint("internal_endpoint"),
  browserEndpoint: endpoint("browser_endpoint"),
  region: config.required("storage", "region"),
  bucket: config.required("storage", "bucket"),
  accessKeyEnv: config.required("storage", "access_key_env"),
  secretKeyEnv: config.required("storage", "secret_key_env"),
  dbPasswordEnv: config.required("database", "password_env"),
  presignTtlSeconds: config.positiveInteger(
    "storage",
    "presign_ttl_seconds",
    maxPresignTtlSeconds,
  ),
  attendanceMaxBytes: config.positiveInteger(
    "storage",
    "attendance_photo_max_bytes",
    5_242_880,
  ),
  correctionMaxBytes: config.positiveInteger(
    "storage",
    "correction_evidence_max_bytes",
    correctionEvidenceMaxBytes,
  ),
  objectTimeoutMs: config.positiveInteger(
    "storage",
    "object_timeout_ms",
    2_147_483_647,
  ),
  pendingRetentionSeconds: config.positiveInteger(
    "storage",
    "pending_retention_seconds",
  ),
  cleanupIntervalMs:
    config.positiveInteger("storage", "cleanup_interval_seconds", 2_147_483) *
    1000,
  cleanupBatchSize: config.positiveInteger("storage", "cleanup_batch_size"),
};

if (storageConfig.pendingRetentionSeconds <= maxPresignTtlSeconds) {
  throw new Error("[storage] pending_retention_seconds must exceed 300");
}
