import { loadConfig, readGrpcServiceConfig } from "@wfh/runtime";

const config = loadConfig(__dirname);

export const serviceConfig = readGrpcServiceConfig(config, "auth");

export const jwtConfig = {
  issuer: config.required("jwt", "issuer"),
  audience: config.required("jwt", "audience"),
  accessTtlSeconds: config.positiveInteger(
    "jwt",
    "access_ttl_seconds",
    4_294_967_295,
  ),
  refreshTtlSeconds: config.positiveInteger(
    "jwt",
    "refresh_ttl_seconds",
    4_294_967_295,
  ),
  maxTokenLength: config.positiveInteger("jwt", "max_token_length"),
};

export const passwordConfig = {
  minLength: config.positiveInteger("password", "min_length"),
  maxLength: config.positiveInteger("password", "max_length"),
  temporaryLength: config.positiveInteger("password", "temporary_length"),
  memoryCost: config.positiveInteger("password", "argon2_memory_kib"),
  timeCost: config.positiveInteger("password", "argon2_time_cost"),
  parallelism: config.positiveInteger("password", "argon2_parallelism", 255),
};

if (passwordConfig.minLength > passwordConfig.maxLength) {
  throw new Error("[password] min_length cannot be greater than max_length");
}
if (
  passwordConfig.temporaryLength < passwordConfig.minLength ||
  passwordConfig.temporaryLength > passwordConfig.maxLength
) {
  throw new Error(
    "[password] temporary_length must be within the configured length range",
  );
}

if (passwordConfig.memoryCost < 8 * passwordConfig.parallelism) {
  throw new Error(
    "[password] argon2_memory_kib must be at least 8 times argon2_parallelism",
  );
}
