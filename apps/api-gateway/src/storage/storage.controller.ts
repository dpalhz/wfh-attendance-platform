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
} from "@nestjs/common";
import { filePurposes } from "@wfh/contracts";
import { Permissions } from "../auth/permissions";
import { StorageClient } from "./storage-client";
import { PresignUploadDto } from "./storage.dto";

@Controller("files")
export class StorageController {
  constructor(private readonly storage: StorageClient) {}

  @Post("presign-upload")
  @Header("Cache-Control", "no-store")
  @Permissions("files.upload")
  presignUpload(@Body() dto: PresignUploadDto) {
    return this.storage.presignUpload({
      ...dto,
      purpose: `FILE_PURPOSE_${dto.purpose}`,
    });
  }

  @Post(":id/confirm")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Permissions("files.upload")
  async confirm(@Param("id", ParseUUIDPipe) id: string) {
    const file = await this.storage.confirmUpload(id);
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
  presignDownload(@Param("id", ParseUUIDPipe) id: string) {
    return this.storage.presignDownload(id);
  }
}
