import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { status, type Metadata } from "@grpc/grpc-js";
import { JwtService } from "@nestjs/jwt";
import { RpcException } from "@nestjs/microservices";
import { serviceNames, uuidPattern, type ServiceName } from "@wfh/contracts";
import {
  internalIdentityHeader,
  type RequestIdentity,
} from "./request-context";

const issuer = "wfh-api-gateway";
const tokenType = "wfh-identity+jwt";
const ttlSeconds = 30;
// Accepts small clock differences between the Gateway and receiving services.
const clockToleranceSeconds = 5;
const jwt = new JwtService();
let signingKey: KeyObject | undefined;
let verificationKey: string | Buffer | undefined;

function keyFile(name: string): Buffer {
  const file = process.env[name];
  if (!file) throw new Error(`Set ${name} to the internal identity key path.`);
  return readFileSync(file);
}

function validRsaKey(key: KeyObject): KeyObject {
  if (
    key.asymmetricKeyType !== "rsa" ||
    (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  ) {
    throw new Error(
      "Internal identity keys must be RSA keys of at least 2048 bits.",
    );
  }
  return key;
}

export function loadIdentitySigningKey() {
  return (signingKey ??= validRsaKey(
    createPrivateKey(keyFile("INTERNAL_IDENTITY_PRIVATE_KEY_FILE")),
  ));
}

export function loadIdentityVerificationKey() {
  return (verificationKey ??= validRsaKey(
    createPublicKey(keyFile("INTERNAL_IDENTITY_PUBLIC_KEY_FILE")),
  ).export({ type: "spki", format: "pem" }));
}

export function issueInternalIdentity(identity: RequestIdentity): string {
  return jwt.sign(
    {
      role: identity.role,
      employeeId: identity.employeeId,
      mustChangePassword: identity.mustChangePassword,
      sid: identity.sessionId,
      sv: identity.sessionVersion,
    },
    {
      algorithm: "RS256",
      privateKey: loadIdentitySigningKey(),
      issuer,
      subject: identity.userId,
      audience: identity.mustChangePassword ? "auth" : [...serviceNames],
      expiresIn: ttlSeconds,
      header: { alg: "RS256", typ: tokenType },
    },
  );
}

function unauthorized() {
  return new RpcException({
    code: status.UNAUTHENTICATED,
    message: "Invalid internal identity.",
  });
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function claimsToIdentity(payload: Record<string, unknown>): RequestIdentity {
  const { sub, role, employeeId, mustChangePassword, sid, sv, iat, exp } =
    payload;
  if (
    !uuid(sub) ||
    typeof mustChangePassword !== "boolean" ||
    (employeeId !== undefined && !uuid(employeeId)) ||
    !uuid(sid) ||
    typeof sv !== "number" ||
    !Number.isSafeInteger(sv) ||
    sv < 1 ||
    typeof iat !== "number" ||
    !Number.isSafeInteger(iat) ||
    iat > Math.floor(Date.now() / 1000) + clockToleranceSeconds ||
    typeof exp !== "number" ||
    !Number.isSafeInteger(exp) ||
    exp <= iat ||
    exp - iat > ttlSeconds
  )
    throw unauthorized();

  const common = {
    userId: sub,
    mustChangePassword,
    sessionId: sid,
    sessionVersion: sv,
  };
  if (role === "ROLE_EMPLOYEE" && employeeId)
    return { ...common, role, employeeId };
  if (role === "ROLE_ADMIN") return { ...common, role, employeeId };
  throw unauthorized();
}

export function readInternalIdentity(
  metadata: Metadata,
  audience: ServiceName,
) {
  const entries = metadata.get(internalIdentityHeader);
  const token = entries[0];
  if (
    entries.length !== 1 ||
    typeof token !== "string" ||
    token.length > 4096
  ) {
    throw unauthorized();
  }
  let decoded: { header: { typ?: string }; payload: Record<string, unknown> };
  try {
    decoded = jwt.verify<typeof decoded>(token, {
      publicKey: loadIdentityVerificationKey(),
      algorithms: ["RS256"],
      issuer,
      audience,
      clockTolerance: clockToleranceSeconds,
      complete: true,
    });
  } catch {
    throw unauthorized();
  }
  if (
    decoded.header.typ !== tokenType ||
    typeof decoded.payload !== "object" ||
    !decoded.payload
  ) {
    throw unauthorized();
  }
  return { identity: claimsToIdentity(decoded.payload), token };
}
