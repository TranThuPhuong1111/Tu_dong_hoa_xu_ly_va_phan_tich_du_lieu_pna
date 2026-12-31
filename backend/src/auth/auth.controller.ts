import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuditService } from '../audit/audit.module.js';
import { AuthService } from './auth.service.js';
import { CurrentUser, Public, type AuthUser } from './decorators.js';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto.js';
import { PasswordResetService } from './password-reset.service.js';
import { RateLimitService } from './rate-limit.service.js';
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from './session-cookie.js';
import { SessionsService } from './sessions.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly passwordReset: PasswordResetService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthUser> {
    await this.rateLimit.check('register', req.ip);
    const user = await this.auth.register(dto);
    await this.audit.log(user.id, 'register', {
      targetLabel: user.email,
      ip: req.ip,
    });
    await this.startSession(user, false, req, res);
    return user;
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthUser> {
    const user = await this.auth.login(dto, req.ip);
    await this.startSession(user, dto.remember ?? false, req, res);
    return user;
  }

  /** Public, so an expired session can still be cleared from the browser. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = readSessionCookie(req);
    if (token) {
      const user = await this.sessions.findUser(token);
      await this.sessions.revoke(token);
      if (user) await this.audit.log(user.id, 'logout', { ip: req.ip });
    }
    clearSessionCookie(res);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  async forgotPassword(
    @Body() { email }: ForgotPasswordDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.rateLimit.check('forgot_password', req.ip);
    this.passwordReset.requestLink(email);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  resetPassword(
    @Body() dto: ResetPasswordDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.passwordReset.reset(dto, req.ip);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private async startSession(
    user: AuthUser,
    remember: boolean,
    req: Request,
    res: Response,
  ): Promise<void> {
    const previous = readSessionCookie(req);
    if (previous) await this.sessions.revoke(previous);
    const { token, expiresAt } = await this.sessions.create(user.id, remember);
    await this.audit.log(user.id, 'login', { ip: req.ip });
    setSessionCookie(res, token, remember ? expiresAt : undefined);
  }
}
