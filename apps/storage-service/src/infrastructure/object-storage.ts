import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { status } from "@grpc/grpc-js";
import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { RpcException } from "@nestjs/microservices";
import { requestSignal, throwIfRequestCancelled } from "@wfh/runtime";
import { storageConfig } from "../config";
import {
  imageTrailer,
  matchesImageHeader,
  type ImageMime,
} from "../storage/image-signature";
import { storageError } from "../storage/storage-errors";

const bucket = storageConfig.bucket;

function uploadMismatch() {
  return storageError(
    status.INVALID_ARGUMENT,
    "Uploaded image does not match its declared type or size.",
  );
}

@Injectable()
export class ObjectStorage implements OnApplicationShutdown {
  private internal?: S3Client;
  private browser?: S3Client;

  isConfigured() {
    return Boolean(
      process.env[storageConfig.accessKeyEnv] &&
      process.env[storageConfig.secretKeyEnv],
    );
  }

  async presignUpload(key: string, mime: ImageMime, size: number) {
    const signingDate = this.signingDate();
    const uploadUrl = await getSignedUrl(
      this.browserClient(),
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: mime,
        ContentLength: size,
        IfNoneMatch: "*",
      }),
      {
        signingDate,
        expiresIn: storageConfig.presignTtlSeconds,
        signableHeaders: new Set([
          "content-type",
          "content-length",
          "if-none-match",
        ]),
      },
    );
    return {
      uploadUrl,
      // Browsers set the signed Content-Length automatically for a Blob.
      requiredHeaders: { "content-type": mime, "if-none-match": "*" },
      expiresAt: this.expiration(signingDate),
    };
  }

  async presignDownload(key: string, mime: string) {
    const signingDate = this.signingDate();
    const downloadUrl = await getSignedUrl(
      this.browserClient(),
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentType: mime,
        ResponseContentDisposition: "attachment",
        ResponseCacheControl: "private, no-store",
      }),
      { signingDate, expiresIn: storageConfig.presignTtlSeconds },
    );
    return { downloadUrl, expiresAt: this.expiration(signingDate) };
  }

  async verifyImage(key: string, mime: ImageMime, size: number) {
    const client = this.internalClient();
    try {
      const object = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
        this.timeout(),
      );
      if (
        object.ContentLength !== size ||
        object.ContentType !== mime ||
        (object.ContentEncoding && object.ContentEncoding !== "identity") ||
        !object.ETag
      ) {
        throw uploadMismatch();
      }
      const bytes = await this.readRange(
        client,
        key,
        object.ETag,
        "bytes=0-31",
      );
      if (!matchesImageHeader(mime, bytes, size)) throw uploadMismatch();
      const trailer = imageTrailer(mime);
      if (trailer) {
        const end = await this.readRange(
          client,
          key,
          object.ETag,
          `bytes=-${trailer.length}`,
        );
        if (!end.equals(trailer)) throw uploadMismatch();
      }
    } catch (error) {
      throwIfRequestCancelled();
      const code =
        error instanceof S3ServiceException
          ? error.$metadata.httpStatusCode
          : undefined;
      if (code === 404) {
        throw storageError(
          status.FAILED_PRECONDITION,
          "Upload is not available yet.",
        );
      }
      if (code === 412) throw uploadMismatch();
      if (error instanceof RpcException) throw error;
      throw storageError(
        status.UNAVAILABLE,
        "Could not verify the uploaded file.",
      );
    }
  }

  async deleteObject(key: string) {
    await this.internalClient().send(
      new DeleteObjectCommand({ Bucket: bucket, Key: key }),
      this.timeout(),
    );
  }

  onApplicationShutdown() {
    this.internal?.destroy();
    this.browser?.destroy();
  }

  private async readRange(
    client: S3Client,
    key: string,
    etag: string,
    range: string,
  ) {
    const { Body } = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        IfMatch: etag,
        Range: range,
      }),
      this.timeout(),
    );
    if (!Body)
      throw storageError(status.UNAVAILABLE, "Could not read uploaded bytes.");
    return Buffer.from(await Body.transformToByteArray());
  }

  private signingDate() {
    return new Date(Math.floor(Date.now() / 1000) * 1000);
  }

  private expiration(signedAt: Date) {
    return new Date(
      signedAt.getTime() + storageConfig.presignTtlSeconds * 1000,
    ).toISOString();
  }

  private timeout() {
    throwIfRequestCancelled();
    const timeout = AbortSignal.timeout(storageConfig.objectTimeoutMs);
    const signal = requestSignal();
    return {
      abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    };
  }

  private browserClient() {
    return (this.browser ??= this.createClient(storageConfig.browserEndpoint));
  }

  private internalClient() {
    return (this.internal ??= this.createClient(
      storageConfig.internalEndpoint,
    ));
  }

  private createClient(endpoint: string) {
    const accessKeyId = process.env[storageConfig.accessKeyEnv];
    const secretAccessKey = process.env[storageConfig.secretKeyEnv];
    if (!accessKeyId || !secretAccessKey) {
      throw storageError(
        status.UNAVAILABLE,
        "Object storage credentials are unavailable.",
      );
    }
    return new S3Client({
      endpoint,
      region: storageConfig.region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
      maxAttempts: 1,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
}
