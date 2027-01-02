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

  private adminEmails(): Set<string> {
    const raw = this.config.get<string>('ADMIN_EMAILS') || '';
    return new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  }

  isAdminEmail(email?: string | null) {
    if (!email) return false;
    return this.adminEmails().has(email.toLowerCase());
  }

  async findGoogleUser(profile: GoogleProfile) {
    if (!profile.email) throw new UnauthorizedException('Google account has no email');
    return this.prisma.user.findFirst({
      where: { OR: [{ googleId: profile.googleId }, { email: profile.email }] },
    });
  }

  async registerGoogleUser(profile: GoogleProfile) {
    if (!profile.email) throw new UnauthorizedException('Google account has no email');

    const existing = await this.findGoogleUser(profile);
    const admin = this.isAdminEmail(profile.email);
    if (existing) {
      return this.prisma.user.update({
        where: { id: existing.id },
        data: {
          googleId: profile.googleId,
          name: profile.name || existing.name,
          avatarUrl: profile.avatarUrl || existing.avatarUrl,
          role: admin ? 'ADMIN' : existing.role,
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
        role: admin ? 'ADMIN' : 'USER',
      },
    });
  }

  async loginGoogleUser(profile: GoogleProfile) {
    const existing = await this.findGoogleUser(profile);
    if (!existing) throw new UnauthorizedException('Account is not registered');

    const admin = this.isAdminEmail(profile.email);
    return this.prisma.user.update({
      where: { id: existing.id },
      data: {
        googleId: profile.googleId,
        name: profile.name || existing.name,
        avatarUrl: profile.avatarUrl || existing.avatarUrl,
        role: admin ? 'ADMIN' : existing.role,
      },
    });
  }

  async devLogin(email?: string, name?: string) {
    const enabled = this.config.get<boolean>('DEV_AUTH_ENABLED');
    if (!enabled) throw new UnauthorizedException('Dev auth is disabled');

    const resolvedEmail = email || 'ibrahim@example.com';
    const role = this.isAdminEmail(resolvedEmail) ? 'ADMIN' : 'USER';
    return this.prisma.user.upsert({
      where: { email: resolvedEmail },
      update: { name: name || undefined, role },
      create: { email: resolvedEmail, name: name || 'Ibrahim', role },
    });
  }

  getUser(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, avatarUrl: true, role: true, workspaceName: true, baseCurrency: true, timezone: true, fiscalYearStart: true, dateFormat: true, numberFormat: true, locale: true, setupCompleted: true, setupFocus: true },
    });
  }

  signToken(user: { id: string; email: string; name: string }): string {
    const payload: JwtPayload = { sub: user.id, email: user.email, name: user.name };
    return this.jwt.sign(payload);
  }

  cookieOptions() {
    const isProd = this.config.get<string>('NODE_ENV') === 'production';
    const domain = (this.config.get<string>('COOKIE_DOMAIN') || '').trim();
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isProd,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      ...(domain ? { domain } : {}),
    };
  }
}