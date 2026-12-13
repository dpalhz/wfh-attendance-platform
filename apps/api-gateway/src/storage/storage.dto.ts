import { filePurposes, type StoragePurpose } from "@wfh/contracts";
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class PresignUploadDto {
  @IsIn(filePurposes)
  purpose!: StoragePurpose;

  @IsString()
  @IsNotEmpty()
  @MaxLength(127)
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(4_294_967_295)
  sizeBytes!: number;
}
