import {
  Controller,
  Post,
  Get,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Req,
  Res,
  Query,
  UnauthorizedException,
  Patch,
  Delete,
  UseInterceptors,
  UploadedFiles,
  Headers,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { OAuthService } from './oauth.service';
import {
  AccountLifecycleService,
  type LifecycleActionDto,
} from './account-lifecycle.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { SubmitVerificationDto } from './dto/submit-verification.dto';
import { FindAccountDto } from './dto/find-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  AUTH_COOKIE_NAME,
  OAUTH_NONCE_COOKIE_NAME,
  extractAuthCookie,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
  getClearOAuthNonceCookieOptions,
  getOAuthNonceCookieOptions,
  parseCookieHeader,
  sanitizeRedirectPath,
} from './auth-security.util';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private oauthService: OAuthService,
    private lifecycleService: AccountLifecycleService,
    private configService: ConfigService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      dto,
      req?.ip || req?.headers?.['x-forwarded-for'] || 'unknown',
    );
    if (
      result &&
      typeof result === 'object' &&
      'access_token' in result &&
      result.access_token
    ) {
      res.cookie(
        AUTH_COOKIE_NAME,
        result.access_token,
        getAuthCookieOptions(req, this.configService),
      );
    }
    return result;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@Req() req) {
    return this.authService.getMe(req.user.id);
  }

  @Post('verify-email')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Req() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyEmail(dto);
    if (
      result &&
      typeof result === 'object' &&
      'access_token' in result &&
      result.access_token
    ) {
      res.cookie(
        AUTH_COOKIE_NAME,
        result.access_token,
        getAuthCookieOptions(req, this.configService),
      );
    }
    return result;
  }

  @Post('resend-verification')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async resendVerification(@Body('email') email: string) {
    return this.authService.resendVerification(email);
  }

  /**
   * "I forgot which email I registered with." File a support ticket with any
   * details the user can give us. Tight rate limit — 2 per 5 min per IP.
   */
  @Post('find-account')
  @Throttle({ default: { limit: 2, ttl: 5 * 60_000 } })
  @HttpCode(HttpStatus.OK)
  async findAccount(@Body() dto: FindAccountDto) {
    return this.authService.findAccount(dto);
  }

  // ───────────────── OAuth (Google) ─────────────────

  @Get('oauth/google/start')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  startGoogleOAuth(
    @Query('next') next: string | undefined,
    @Query('portal') portal: string | undefined,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const safeNext = sanitizeRedirectPath(next, '/');
    const resolvedPortal = portal === 'admin' ? 'admin' : 'web';
    const { url, nonce } = this.oauthService.getAuthorizationUrl({
      next: safeNext,
      portal: resolvedPortal,
    });
    res.cookie(
      OAUTH_NONCE_COOKIE_NAME,
      nonce,
      getOAuthNonceCookieOptions(req, this.configService),
    );
    res.redirect(url);
  }

  @Get('oauth/google/callback')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async googleOAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const cookies = parseCookieHeader(req?.headers?.cookie);
    const cookieNonce = cookies[OAUTH_NONCE_COOKIE_NAME] || null;
    res.clearCookie(
      OAUTH_NONCE_COOKIE_NAME,
      getClearOAuthNonceCookieOptions(req, this.configService),
    );

    try {
      const result = await this.oauthService.handleCallback(
        code,
        state,
        cookieNonce,
      );
      // Deliver only a 60-second single-use exchange code (never the raw JWT)
      // in the URL hash; the callback page exchanges it via POST /auth/oauth/exchange.
      const dest = new URL(result.frontend_success_url);
      const params = new URLSearchParams();
      params.set('code', result.exchange_code);
      if (result.next)
        params.set('next', sanitizeRedirectPath(result.next, '/'));
      dest.hash = params.toString();
      return res.redirect(dest.toString());
    } catch (err: any) {
      const fe = (
        this.configService.get<string>('FRONTEND_URL') ||
        'http://localhost:3000'
      ).replace(/\/+$/, '');
      const url = new URL(`${fe}/login`);
      url.searchParams.set('oauth_error', err?.message || 'Sign-in failed.');
      return res.redirect(url.toString());
    }
  }

  @Post('oauth/exchange')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async exchangeOAuthCode(
    @Body('code') code: string,
    @Req() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exchanged = await this.oauthService.exchangeOAuthCode(code);
    res.cookie(
      AUTH_COOKIE_NAME,
      exchanged.access_token,
      getAuthCookieOptions(req, this.configService),
    );
    return {
      authenticated: true,
      user: exchanged.user,
      next: exchanged.next,
    };
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('submit-verification')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'idImage', maxCount: 1 },
      { name: 'salesProof', maxCount: 1 },
    ]),
  )
  async submitVerification(
    @Req() req,
    @Body() dto: SubmitVerificationDto,
    @UploadedFiles()
    files: {
      idImage?: Express.Multer.File[];
      salesProof?: Express.Multer.File[];
    },
  ) {
    return this.authService.submitVerification(req.user.id, dto, {
      idImage: files?.idImage?.[0],
      salesProof: files?.salesProof?.[0],
    });
  }

  @Get('approval-status')
  @UseGuards(JwtAuthGuard)
  async getApprovalStatus(@Req() req) {
    return this.authService.getApprovalStatus(req.user.id);
  }

  @Post('start-seller-setup')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async startSellerSetup(
    @Req() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.startSellerSetup(req.user.id);
    if (
      result &&
      typeof result === 'object' &&
      'access_token' in result &&
      result.access_token
    ) {
      res.cookie(
        AUTH_COOKIE_NAME,
        result.access_token,
        getAuthCookieOptions(req, this.configService),
      );
    }
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: any, @Res({ passthrough: true }) res: Response) {
    const authHeader = req?.headers?.authorization;
    const headerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : null;
    const token = headerToken || extractAuthCookie(req);
    res.clearCookie(
      AUTH_COOKIE_NAME,
      getClearAuthCookieOptions(req, this.configService),
    );
    if (token) {
      return this.authService.logout(token);
    }
    return { message: 'Logged out successfully' };
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  async updateProfile(@Req() req, @Body() dto: UpdateProfileDto) {
    return this.authService.updateProfile(req.user.id, dto);
  }

  @Get('export-data')
  @UseGuards(JwtAuthGuard)
  async exportData(@Req() req) {
    return this.authService.exportData(req.user.id);
  }

  @Get('account/lifecycle-status')
  @UseGuards(JwtAuthGuard)
  async getAccountLifecycleStatus(@Req() req) {
    return this.lifecycleService.getLifecycleStatus(req.user.id);
  }

  @Post('account/disable')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disableAccount(
    @Req() req,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: LifecycleActionDto,
  ) {
    const result = await this.lifecycleService.disableAccount(req.user.id, dto);
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1] || extractAuthCookie(req);
    res.clearCookie(
      AUTH_COOKIE_NAME,
      getClearAuthCookieOptions(req, this.configService),
    );
    if (token) {
      await this.authService.logout(token);
    }
    return result;
  }

  @Post('account/reactivate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async reactivateAccount(@Req() req) {
    return this.lifecycleService.reactivateAccount(req.user.id);
  }

  @Post('account/cancel-deletion')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async cancelScheduledDeletion(@Req() req) {
    return this.lifecycleService.cancelScheduledDeletion(req.user.id);
  }

  @Post('account/delete')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async deleteAccountPost(
    @Req() req,
    @Res({ passthrough: true }) res: Response,
    @Body() dto?: LifecycleActionDto,
  ) {
    const result = await this.lifecycleService.requestAccountDeletion(
      req.user.id,
      dto,
    );
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1] || extractAuthCookie(req);
    res.clearCookie(
      AUTH_COOKIE_NAME,
      getClearAuthCookieOptions(req, this.configService),
    );
    if (token) {
      await this.authService.logout(token);
    }
    return result;
  }

  @Delete('account')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async deleteAccount(
    @Req() req,
    @Res({ passthrough: true }) res: Response,
    @Body() dto?: LifecycleActionDto,
  ) {
    const result = await this.lifecycleService.requestAccountDeletion(
      req.user.id,
      dto,
    );
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1] || extractAuthCookie(req);
    res.clearCookie(
      AUTH_COOKIE_NAME,
      getClearAuthCookieOptions(req, this.configService),
    );
    if (token) {
      await this.authService.logout(token);
    }
    return result;
  }

  // ───────────────── 2FA ─────────────────

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  async twoFactorStatus(@Req() req) {
    return this.authService.getTwoFactorStatus(req.user.id);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async twoFactorSetup(@Req() req) {
    return this.authService.setup2fa(req.user.id);
  }

  @Post('2fa/enable')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async twoFactorEnable(@Req() req, @Body('code') code: string) {
    return this.authService.enable2fa(req.user.id, code);
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async twoFactorDisable(
    @Req() req,
    @Body()
    body: { password: string; totp_code?: string; backup_code?: string },
  ) {
    return this.authService.disable2fa(req.user.id, body);
  }

  @Post('2fa/backup-codes/regenerate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async regenerateBackupCodes(@Req() req, @Body('password') password: string) {
    return this.authService.regenerateBackupCodes(req.user.id, password);
  }

  // ───────────────── 2FA via SMS ─────────────────

  @Post('2fa/sms/setup')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async twoFactorSmsSetup(@Req() req, @Body('phone') phone: string) {
    return this.authService.setup2faSms(req.user.id, phone);
  }

  @Post('2fa/sms/enable')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async twoFactorSmsEnable(@Req() req, @Body('code') code: string) {
    return this.authService.enable2faSms(req.user.id, code);
  }

  /**
   * Unauthenticated: re-issues an SMS login code after the user has entered
   * a valid email+password but lost / dismissed the first SMS.
   */
  @Post('2fa/sms/resend')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async twoFactorSmsResend(@Body() body: { email: string; password: string }) {
    return this.authService.resendSmsLoginCode(body.email, body.password);
  }
}

@SkipThrottle()
@Controller('cron')
export class AccountLifecycleCronController {
  constructor(
    private readonly lifecycleService: AccountLifecycleService,
    private readonly configService: ConfigService,
  ) {}

  @Post('account-deletions/process')
  @HttpCode(HttpStatus.OK)
  async processScheduledDeletions(
    @Headers('x-cron-token') token: string | undefined,
  ) {
    const expected = this.configService.get<string>('CRON_SECRET');
    if (!expected) {
      throw new UnauthorizedException(
        'CRON_SECRET is not configured on this environment',
      );
    }
    if (!token || token !== expected) {
      throw new UnauthorizedException('Invalid cron token');
    }
    return this.lifecycleService.processScheduledDeletions();
  }
}
