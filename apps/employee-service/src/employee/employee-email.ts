import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { Injectable } from "@nestjs/common";
import { employeeConfig } from "../config";

const nonceSize = 12;
const tagSize = 16;
const formatVersion = 1;

function loadKey(envName: string): Buffer {
  const value = process.env[envName];
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(
      `Set ${envName} to an independently generated 32-byte hex key`,
    );
  }
  return Buffer.from(value, "hex");
}

@Injectable()
export class EmployeeEmail {
  private keys?: { encryption: Buffer; index: Buffer };

  normalize(email: string): string {
    return email.trim().toLowerCase();
  }

  searchIndex(email: string): Buffer {
    return createHmac("sha256", this.loadKeys().index)
      .update(this.normalize(email), "utf8")
      .digest();
  }

  encrypt(employeeId: string, email: string): Buffer {
    const nonce = randomBytes(nonceSize);
    const cipher = createCipheriv(
      "aes-256-gcm",
      this.loadKeys().encryption,
      nonce,
    );
    cipher.setAAD(Buffer.from(employeeId));
    const ciphertext = Buffer.concat([
      cipher.update(this.normalize(email), "utf8"),
      cipher.final(),
    ]);
    return Buffer.concat([
      Buffer.from([formatVersion]),
      nonce,
      cipher.getAuthTag(),
      ciphertext,
    ]);
  }

  decrypt(employeeId: string, envelope: Buffer): string {
    if (
      envelope[0] !== formatVersion ||
      envelope.length <= 1 + nonceSize + tagSize
    ) {
      throw new Error("Unsupported employee email ciphertext");
    }
    const nonce = envelope.subarray(1, 1 + nonceSize);
    const tag = envelope.subarray(1 + nonceSize, 1 + nonceSize + tagSize);
    const ciphertext = envelope.subarray(1 + nonceSize + tagSize);
    const cipher = createDecipheriv(
      "aes-256-gcm",
      this.loadKeys().encryption,
      nonce,
      {
        authTagLength: tagSize,
      },
    );
    cipher.setAAD(Buffer.from(employeeId));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString(
      "utf8",
    );
  }

  private loadKeys() {
    if (!this.keys) {
      const encryption = loadKey(employeeConfig.emailEncryptionKeyEnv);
      const index = loadKey(employeeConfig.emailBlindIndexKeyEnv);
      if (encryption.equals(index)) {
        throw new Error(
          "Employee email encryption and blind index must use different keys",
        );
      }
      this.keys = { encryption, index };
    }
    return this.keys;
  }
}
