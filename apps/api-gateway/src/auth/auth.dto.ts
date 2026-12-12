import { usernamePattern } from "@wfh/contracts";
import { IsNotEmpty, IsString, Matches } from "class-validator";

export class LoginDto {
  @IsString()
  @Matches(usernamePattern)
  username!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  @IsString()
  @IsNotEmpty()
  newPassword!: string;
}
