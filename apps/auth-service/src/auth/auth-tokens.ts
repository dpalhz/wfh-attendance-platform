import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { jwtConfig } from "../config";
import { unauthenticated } from "./auth-errors";

const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export interface AccessClaims {
  sub: string;
  sid: string;
  sv: number;
}

interface SigningKeys {
  privateKey: KeyObject;
  publicKey: string | Buffer;
}

export function makeRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

@Injectable()
export class AuthTokens {
  private readonly jwt = new JwtService();
  private keys?: SigningKeys;

  sign(claims: AccessClaims): string {
    const { privateKey } = this.signingKeys();
    const token = this.jwt.sign(claims, {
      privateKey,
      algorithm: "RS256",
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: jwtConfig.accessTtlSeconds,
    });
    if (token.length > jwtConfig.maxTokenLength) {
      throw new Error("The signed JWT exceeds [jwt] max_token_length");
    }
    return token;
  }

  verify(token: string): AccessClaims {
    if (
      typeof token !== "string" ||
      token.length === 0 ||
      token.length > jwtConfig.maxTokenLength
    ) {
      throw unauthenticated();
    }

    const { publicKey } = this.signingKeys();
    let claims: Partial<AccessClaims> & { exp?: number };
    try {
      claims = this.jwt.verify<typeof claims>(token, {
        publicKey,
        algorithms: ["RS256"],
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      });
    } catch {
      throw unauthenticated();
    }

    const { sub, sid, sv, exp } = claims;
    if (
      typeof sub !== "string" ||
      !uuidPattern.test(sub) ||
      typeof sid !== "string" ||
      !uuidPattern.test(sid) ||
      typeof sv !== "number" ||
      !Number.isSafeInteger(sv) ||
      sv < 1 ||
      typeof exp !== "number" ||
      !Number.isSafeInteger(exp)
    ) {
      throw unauthenticated();
    }

    return { sub, sid, sv };
  }

  private signingKeys(): SigningKeys {
    if (this.keys) {
      return this.keys;
    }

    const keyPath = process.env.AUTH_JWT_PRIVATE_KEY_FILE;
    if (!keyPath) {
      throw new Error("Missing AUTH_JWT_PRIVATE_KEY_FILE");
    }

    const privateKey = createPrivateKey(readFileSync(keyPath));
    if (
      privateKey.asymmetricKeyType !== "rsa" ||
      (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    ) {
      throw new Error(
        "AUTH_JWT_PRIVATE_KEY_FILE must contain an RSA key of at least 2048 bits",
      );
    }

    const publicKey = createPublicKey(privateKey).export({
      type: "spki",
      format: "pem",
    });
    this.keys = { privateKey, publicKey };
    return this.keys;
  }
}
