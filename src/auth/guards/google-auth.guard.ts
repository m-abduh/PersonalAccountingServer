import { ExecutionContext, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  constructor(private readonly config: ConfigService) {
    super();
  }

  private safeNext(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const v = value.trim();
    if (!v.startsWith('/') || v.startsWith('//')) return null;
    if (v.includes('://')) return null;
    return v;
  }

  canActivate(context: ExecutionContext) {
    const id = this.config.get<string>('GOOGLE_CLIENT_ID');
    const secret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    if (!id || !secret) {
      throw new ServiceUnavailableException('Google OAuth is not configured');
    }

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const next = this.safeNext(req.query?.next);
    const intent = req.query?.intent === 'register' ? 'register' : req.query?.intent === 'login' ? 'login' : req.query?.intent === 'admin' ? 'admin' : null;
    const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure: this.config.get<string>('NODE_ENV') === 'production', path: '/', maxAge: 10 * 60 * 1000 };
    if (next) res.cookie('pa_next', next, cookieOpts); else res.clearCookie('pa_next', { path: '/' });
    if (intent) res.cookie('pa_auth_intent', intent, cookieOpts); else res.clearCookie('pa_auth_intent', { path: '/' });

    return super.canActivate(context);
  }
}
