import { randomBytes } from "node:crypto";
import { Algorithm, hash } from "@node-rs/argon2";
import { passwordConfig } from "../config";

export function hashPassword(password: string | Buffer): Promise<string> {
  return hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: passwordConfig.memoryCost,
    timeCost: passwordConfig.timeCost,
    parallelism: passwordConfig.parallelism,
  });
}

export function makeTemporaryPassword(): string {
  const length = passwordConfig.temporaryLength;
  return randomBytes(Math.ceil((length * 3) / 4))
    .toString("base64url")
    .slice(0, length);
}
