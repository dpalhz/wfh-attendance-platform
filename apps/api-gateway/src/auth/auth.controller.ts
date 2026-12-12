import {
  BadGatewayException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { refreshTokenPattern } from "@wfh/contracts";
import type { Session__Output } from "@wfh/contracts/generated/auth/v1/Session";
import { parse } from "cookie";
import type { Request, Response } from "express";
import { gatewayConfig } from "../config";
import { getRequestId } from "../request-logging";
import { AuthClient } from "./auth-client";
import { ChangePasswordDto, LoginDto } from "./auth.dto";
import type { AuthenticatedRequest } from "./auth.guard";
import { Permissions, Public, publicIdentity } from "./permissions";

const { name: refreshCookie, options: cookieOptions } =
  gatewayConfig.refreshCookie;

function checkOrigin(request: Request) {
  if (
    request.headers.origin &&
    request.headers.origin !== gatewayConfig.webOrigin
  ) {
    throw new ForbiddenException();
  }
}

function readRefreshToken(request: Request): string | undefined {
  const value = parse(request.headers.cookie ?? "")[refreshCookie];
  return value && refreshTokenPattern.test(value) ? value : undefined;
}

function writeSession(response: Response, session: Session__Output) {
  const user = publicIdentity(session.identity);
  if (
    !session.accessToken ||
    !refreshTokenPattern.test(session.refreshToken) ||
    session.accessExpiresInSeconds < 1 ||
    session.refreshExpiresInSeconds < 1
  ) {
    throw new BadGatewayException();
  }

  response.setHeader("Cache-Control", "no-store");
  response.cookie(refreshCookie, session.refreshToken, {
    ...cookieOptions,
    maxAge: session.refreshExpiresInSeconds * 1000,
  });
  return {
    accessToken: session.accessToken,
    expiresIn: session.accessExpiresInSeconds,
    user,
  };
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthClient) {}

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    checkOrigin(request);
    return writeSession(
      response,
      await this.auth.login(dto, getRequestId(request)),
    );
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    checkOrigin(request);
    const token = readRefreshToken(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    return writeSession(
      response,
      await this.auth.refresh(token, getRequestId(request)),
    );
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    checkOrigin(request);
    const token = readRefreshToken(request);
    if (token) {
      await this.auth.logout(token, getRequestId(request));
    }
    response.clearCookie(refreshCookie, cookieOptions);
  }

  @Permissions("auth.password.change")
  @Patch("password")
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.changePassword(
      { ...dto, accessToken: request.auth.accessToken },
      getRequestId(request),
    );
    response.clearCookie(refreshCookie, cookieOptions);
  }
}
