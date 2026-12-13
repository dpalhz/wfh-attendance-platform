import {
  BadGatewayException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import { filePurposes } from "@wfh/contracts";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { Permissions } from "../auth/permissions";
import { StorageClient } from "./storage-client";
import { PresignUploadDto } from "./storage.dto";

@Controller("files")
export class StorageController {
  constructor(private readonly storage: StorageClient) {}

  @Post("presign-upload")
  @Header("Cache-Control", "no-store")
  @Permissions("files.upload")
  presignUpload(
    @Body() dto: PresignUploadDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.storage.presignUpload(
      { ...dto, purpose: `FILE_PURPOSE_${dto.purpose}` },
      request,
    );
  }

  @Post(":id/confirm")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("files.upload")
  async confirm(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const file = await this.storage.confirmUpload(id, request);
    const purpose = filePurposes.find(
      (value) => file.purpose === `FILE_PURPOSE_${value}`,
    );
    if (
      !file.fileId ||
      !file.ownerId ||
      !purpose ||
      file.status !== "FILE_STATUS_READY"
    ) {
      throw new BadGatewayException();
    }
    return {
      fileId: file.fileId,
      ownerId: file.ownerId,
      purpose,
      status: "READY",
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
    };
  }

  @Get(":id/presign-download")
  @Header("Cache-Control", "no-store")
  @Permissions("files.read")
  presignDownload(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.storage.presignDownload(id, request);
  }
}
