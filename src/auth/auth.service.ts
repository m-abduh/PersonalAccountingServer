import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import type { GoogleProfile, JwtPayload } from './auth.types.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async validateOrCreateGoogleUser(profile: GoogleProfile) {
    if (!profile.email) throw new UnauthorizedException('Google account has no email');

    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ googleId: profile.googleId }, { email: profile.email }] },
    });

    if (existing) {
      return this.prisma.user.update({
        where: { id: existing.id },
        data: {
          googleId: profile.googleId,
          name: profile.name || existing.name,
          avatarUrl: profile.avatarUrl || existing.avatarUrl,
        },
      });
    }

    return this.prisma.user.create({
      data: {
        email: profile.email,
        name: profile.name,
        googleId: profile.googleId,
        avatarUrl: profile.avatarUrl,
        workspaceName: 'Personal',
      },
    });
  }

  async devLogin(email?: string, name?: string) {
    const enabled = this.config.get<boolean>('DEV_AUTH_ENABLED');
    if (!enabled) throw new UnauthorizedException('Dev auth is disabled');

    const resolvedEmail = email || 'ibrahim@example.com';
    return this.prisma.user.upsert({
      where: { email: resolvedEmail },
      update: { name: name || undefined },
      create: { email: resolvedEmail, name: name || 'Ibrahim' },
    });
  }

  signToken(user: { id: string; email: string; name: string }): string {
    const payload: JwtPayload = { sub: user.id, email: user.email, name: user.name };
    return this.jwt.sign(payload);
  }

  cookieOptions() {
    const isProd = this.config.get<string>('NODE_ENV') === 'production';
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isProd,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    };
  }
}
