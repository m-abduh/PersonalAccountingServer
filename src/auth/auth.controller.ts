import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { devLoginSchema } from './dto/dev-login.dto.js';
import type { DevLoginDto } from './dto/dev-login.dto.js';
import { GoogleAuthGuard } from './guards/google-auth.guard.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private safeNext(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const v = value.trim();
    if (!v.startsWith('/') || v.startsWith('//')) return null;
    if (v.includes('://')) return null;
    return v;
  }

  @Public()
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({ summary: 'Start Google OAuth flow' })
  async google(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const next = this.safeNext(req.query.next);
    const intent = req.query.intent === 'register' ? 'register' : req.query.intent === 'login' ? 'login' : req.query.intent === 'admin' ? 'admin' : null;
    const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure: this.config.get<string>('NODE_ENV') === 'production', path: '/', maxAge: 10 * 60 * 1000 };
    if (next) res.cookie('pa_next', next, cookieOpts); else res.clearCookie('pa_next', { path: '/' });
    if (intent) res.cookie('pa_auth_intent', intent, cookieOpts); else res.clearCookie('pa_auth_intent', { path: '/' });
    return;
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  @ApiOperation({ summary: 'Google OAuth callback' })
  async googleCallback(@Req() req: Request, @Res() res: Response): Promise<void> {
    const profile = req.user as { googleId: string; email: string; name: string; avatarUrl?: string };
    const intentRaw = (req as any).cookies?.pa_auth_intent;
    const intent = intentRaw === 'register' ? 'register' : intentRaw === 'login' ? 'login' : intentRaw === 'admin' ? 'admin' : null;
    const existing = await this.auth.findGoogleUser(profile);
    const clientUrl = this.config.get<string>('CLIENT_URL') || 'http://localhost:3000';
    const nextCookie = this.safeNext((req as any).cookies?.pa_next);
    res.clearCookie('pa_next', { path: '/' });
    res.clearCookie('pa_auth_intent', { path: '/' });

    if (intent === 'login' && !existing) {
      const qs = nextCookie ? `?next=${encodeURIComponent(nextCookie)}&error=not_registered` : '?error=not_registered';
      res.redirect(`${clientUrl}/register${qs}`);
      return;
    }

    const user = await this.auth.validateOrCreateGoogleUser(profile);
    const token = this.auth.signToken(user);
    res.cookie('pa_token', token, this.auth.cookieOptions());
    const role = (user as { role?: string }).role;
    const adminDest = nextCookie && nextCookie.startsWith('/admin') ? nextCookie : '/admin/dashboard';
    const next = role === 'ADMIN' && intent === 'admin' ? adminDest : (nextCookie || '/dashboard');
    res.redirect(`${clientUrl}${next}`);
  }

  @Public()
  @Post('dev-login')
  @ApiOperation({ summary: 'Development-only login (disabled in production)' })
  async devLogin(
    @Body(new ZodValidationPipe(devLoginSchema)) body: DevLoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.auth.devLogin(body.email, body.name);
    const token = this.auth.signToken(user);
    res.cookie('pa_token', token, this.auth.cookieOptions());
    return { ok: true, user: { id: user.id, email: user.email, name: user.name } };
  }

  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user' })
  async me(@CurrentUser() user: AuthUser) {
    const full = await this.auth.getUser(user.id);
    return { user: full ?? user };
  }

  @Public()
  @Post('logout')
  @ApiOperation({ summary: 'Logout current user' })
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('pa_token', { path: '/' });
    return { ok: true };
  }
}
