import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';

const userSelect = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  workspaceName: true,
  baseCurrency: true,
  timezone: true,
  fiscalYearStart: true,
  dateFormat: true,
  numberFormat: true,
  locale: true,
} as const;

function daysBetween(a: Date, b: Date) {
  const ms = 24 * 60 * 60 * 1000;
  return Math.floor((b.getTime() - a.getTime()) / ms);
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureTrial(userId: string) {
    const active = await this.prisma.subscription.findFirst({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] as any } },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
    if (active) return active;

    const any = await this.prisma.subscription.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, include: { plan: true } });
    if (any) return any;

    let plan = await this.prisma.plan.findFirst({ where: { slug: 'free-trial' } });
    if (!plan) {
      plan = await this.prisma.plan.findFirst({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    }
    if (!plan) {
      plan = await this.prisma.plan.create({
        data: {
          slug: 'free-trial',
          name: 'Free Trial',
          description: 'Try all features free for 15 days.',
          price: 0 as any,
          currency: 'USD',
          durationDays: 15,
          durationLabel: '15 days',
          features: ['All features'],
          active: true,
          popular: false,
          sortOrder: 1,
        } as any,
      });
    }

    const start = new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + (plan.durationDays || 15));

    return this.prisma.subscription.create({
      data: {
        userId,
        planId: plan.id,
        status: (plan.slug === 'free-trial' ? 'TRIALING' : 'ACTIVE') as any,
        provider: 'MANUAL' as any,
        startDate: start,
        endDate: end,
        autoRenew: false,
      } as any,
      include: { plan: true },
    });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: userSelect });
    if (!user) return null;
    await this.ensureTrial(userId).catch(() => null);
    const now = new Date();
    const subs = await this.prisma.subscription.findMany({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] as any } },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      include: { plan: true },
    });
    const coversNow = (s: any) => {
      const start = s.startDate ? new Date(s.startDate) : null;
      const end = s.endDate ? new Date(s.endDate) : null;
      return (!start || start <= now) && (!end || end >= now);
    };
    const sub = subs.find(coversNow) || subs.find((s: any) => s.startDate && new Date(s.startDate) > now) || subs[subs.length - 1] || null;
    let currentPlan = null as null | { name: string; slug: string; status: string; endsAt: string | null; startsAt: string | null; daysLeft: number | null; daysUsed: number | null; totalDays: number | null };
    if (sub) {
      const start = sub.startDate ? new Date(sub.startDate) : null;
      const end = sub.endDate ? new Date(sub.endDate) : null;
      const totalDays = start && end ? Math.max(0, daysBetween(start, end)) : (sub.plan?.durationDays ?? null);
      const refNow = start && start > now ? start : now;
      const daysUsed = start ? Math.max(0, daysBetween(start, refNow)) : null;
      const daysLeft = end ? Math.max(0, Math.ceil((end.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))) : null;
      currentPlan = {
        name: sub.plan.name,
        slug: sub.plan.slug,
        status: sub.status,
        endsAt: end ? end.toISOString() : null,
        startsAt: start ? start.toISOString() : null,
        daysLeft,
        daysUsed: totalDays != null && daysUsed != null ? Math.min(daysUsed, totalDays) : daysUsed,
        totalDays,
      };
    }
    return { ...user, currentPlan };
  }

  update(userId: string, data: UpdateUserDto) {
    return this.prisma.user.update({ where: { id: userId }, data, select: userSelect });
  }
}
