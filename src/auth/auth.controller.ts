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

  @Public()
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({ summary: 'Start Google OAuth flow' })
  async google(): Promise<void> {
    return;
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  @ApiOperation({ summary: 'Google OAuth callback' })
  async googleCallback(@Req() req: Request, @Res() res: Response): Promise<void> {
    const profile = req.user as { googleId: string; email: string; name: string; avatarUrl?: string };
    const user = await this.auth.validateOrCreateGoogleUser(profile);
    const token = this.auth.signToken(user);
    res.cookie('pa_token', token, this.auth.cookieOptions());
    const clientUrl = this.config.get<string>('CLIENT_URL') || 'http://localhost:3000';
    const role = (user as { role?: string }).role;
    const next = role === 'ADMIN' ? '/admin/dashboard' : '/dashboard';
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

  @Post('logout')
  @ApiOperation({ summary: 'Logout current user' })
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('pa_token', { path: '/' });
    return { ok: true };
  }
}
