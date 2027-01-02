import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { SetupDto } from './dto/setup.dto.js';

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
  setupCompleted: true,
  setupFocus: true,
} as const;

function daysBetween(a: Date, b: Date) {
  const ms = 24 * 60 * 60 * 1000;
  return Math.floor((b.getTime() - a.getTime()) / ms);
}

function key(v: string) { return v.trim().toLowerCase(); }
function cleanStr(v: string | undefined | null) { const s = (v ?? '').trim(); return s || undefined; }
function parseDate(value?: string) {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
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

    // Only first-time users get a trial. Use a transaction + advisory lock to avoid race-created duplicates.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trial:${userId}`}))`;
      const again = await tx.subscription.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, include: { plan: true } });
      if (again) return again;

      let plan = await tx.plan.findFirst({ where: { slug: 'free-trial' } });
      if (!plan) {
        plan = await tx.plan.findFirst({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
      }
      if (!plan) {
        plan = await tx.plan.create({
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

      return tx.subscription.create({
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
    const allSubs = await this.prisma.subscription.findMany({ where: { userId }, include: { plan: true } });
    const trialUsed = allSubs.some((s: any) => s.plan?.slug === 'free-trial' || Number(s.plan?.price ?? 0) === 0);
    const paidActive = subs.find((s: any) => coversNow(s) && Number(s.plan?.price ?? 0) > 0 && s.plan?.slug !== 'free-trial') || null;
    const paidScheduled = allSubs.find((s: any) => {
      const start = s.startDate ? new Date(s.startDate) : null;
      const end = s.endDate ? new Date(s.endDate) : null;
      const status = String(s.status || '').toUpperCase();
      return start && start > now && (!end || end > now) && status !== 'CANCELED' && Number(s.plan?.price ?? 0) > 0 && s.plan?.slug !== 'free-trial';
    }) || null;
    const highestPaid = [...allSubs].filter((s: any) => Number(s.plan?.price ?? 0) > 0 && String(s.status || '').toUpperCase() !== 'CANCELED').sort((a: any, b: any) => (b.plan?.durationDays ?? 0) - (a.plan?.durationDays ?? 0))[0] || null;
    const hasEverPaid = allSubs.some((s: any) => Number(s.plan?.price ?? 0) > 0 && s.plan?.slug !== 'free-trial' && String(s.status || '').toUpperCase() !== 'CANCELED');
    const activeOrScheduledPaidSlugs = Array.from(new Set(allSubs.filter((s: any) => {
      const start = s.startDate ? new Date(s.startDate) : null;
      const end = s.endDate ? new Date(s.endDate) : null;
      const status = String(s.status || '').toUpperCase();
      if (status === 'CANCELED') return false;
      if (!(Number(s.plan?.price ?? 0) > 0) || s.plan?.slug === 'free-trial') return false;
      const activeNow = (!start || start <= now) && (!end || end >= now) && status !== 'INACTIVE';
      const scheduled = !!start && start > now && (!end || end > now);
      return activeNow || scheduled;
    }).map((s: any) => s.plan?.slug).filter(Boolean)));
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
    return {
      ...user,
      currentPlan,
      planState: {
        trialUsed,
        hasEverPaid,
        currentPlanSlug: sub?.plan?.slug ?? null,
        currentPlanActive: !!sub && coversNow(sub),
        activePaidSlug: paidActive?.plan?.slug ?? null,
        scheduledPaidSlug: paidScheduled?.plan?.slug ?? null,
        highestPaidDurationDays: highestPaid?.plan?.durationDays ?? 0,
        activeOrScheduledPaidSlugs,
      },
    };
  }

  update(userId: string, data: UpdateUserDto) {
    return this.prisma.user.update({ where: { id: userId }, data, select: userSelect });
  }

  async setup(userId: string, dto: SetupDto) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setup:${userId}`}))`;
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, setupCompleted: true } });
      if (!user) throw new BadRequestException('User not found');
      if (user.setupCompleted) throw new BadRequestException('Setup already completed');

      // Chart of accounts (dedupe by code)
      const coaSeen = new Set<string>();
      for (const row of dto.chartAccounts) {
        const code = row.code.trim();
        const k = code.toLowerCase();
        if (!code || coaSeen.has(k)) continue;
        coaSeen.add(k);
        await tx.chartAccount.upsert({
          where: { userId_code: { userId, code } },
          update: { name: row.name.trim(), type: row.type as any, normalBalance: row.normalBalance as any, isActive: true },
          create: { userId, code, name: row.name.trim(), type: row.type as any, normalBalance: row.normalBalance as any, isActive: true },
        });
      }

      // Budgets (COA is master data: budgets link to EXPENSE chart accounts)
      for (const row of dto.budgets) {
        const amount = Number(row.amount ?? 0);
        if (!(amount > 0)) continue;
        const coaName = (row.chartAccountName || row.categoryName || '').trim();
        const coaCode = (row.chartAccountCode || '').trim();
        let coa = null as any;
        if (coaCode) coa = await tx.chartAccount.findFirst({ where: { userId, code: coaCode } });
        if (!coa && coaName) coa = await tx.chartAccount.findFirst({ where: { userId, type: 'EXPENSE' as any, name: { equals: coaName, mode: 'insensitive' as any } } });
        if (!coa && coaName) {
          const last = await tx.chartAccount.findMany({ where: { userId, type: 'EXPENSE' as any }, select: { code: true } });
          const used = new Set(last.map((x: any) => Number(String(x.code).trim())).filter((n: number) => Number.isInteger(n) && n >= 5001 && n < 6000));
          let codeNum = 5001; while (used.has(codeNum)) codeNum++;
          coa = await tx.chartAccount.create({ data: { userId, code: coaCode || String(codeNum), name: coaName, type: 'EXPENSE' as any, normalBalance: 'DEBIT' as any, isActive: true } });
        }
        if (!coa || coa.type !== 'EXPENSE') continue;
        const periodUnit = (row.periodUnit || 'MONTH') as any;
        const periodValue = Math.max(1, Math.floor(Number(row.periodValue || 1)));
        const name = (row.name || coaName || coa.name || '').trim() || coa.name;
        const existing = await tx.budget.findFirst({ where: { userId, name: { equals: name, mode: 'insensitive' as any }, chartAccountId: coa.id, periodUnit, periodValue } as any });
        if (existing) {
          await tx.budget.update({ where: { id: existing.id }, data: { amount: amount as any } });
        } else {
          await tx.budget.create({
            data: { userId, name, chartAccountId: coa.id, periodUnit, periodValue, amount: amount as any, status: 'ON_TRACK' as any },
          });
        }
      }

      // Payment accounts (COA ASSET master data, dedupe by name)
      const acctSeen = new Set<string>();
      for (const row of dto.accounts) {
        const name = row.name.trim();
        const k = key(name);
        if (!name || acctSeen.has(k)) continue;
        acctSeen.add(k);
        const existing: any = await tx.chartAccount.findFirst({ where: { userId, type: 'ASSET' as any, name: { equals: name, mode: 'insensitive' as any } } as any });
        if (existing) {
          await tx.chartAccount.update({ where: { id: existing.id }, data: { isPaymentAccount: true, accountKind: (row.type as any) || 'OTHER', currency: (row.currency || dto.profile.baseCurrency || 'IDR').trim(), openingBalance: Number(row.openingBalance ?? 0) as any, isActive: true } as any });
          continue;
        }
        const last = await tx.chartAccount.findMany({ where: { userId, type: 'ASSET' as any }, select: { code: true } as any });
        const used = new Set(last.map((x: any) => Number(String(x.code).trim())).filter((n: number) => Number.isInteger(n) && n >= 1001 && n < 2000));
        let codeNum = 1101; while (used.has(codeNum)) codeNum++;
        await tx.chartAccount.create({
          data: {
            userId,
            code: String(codeNum),
            name,
            type: 'ASSET' as any,
            normalBalance: 'DEBIT' as any,
            isActive: true,
            accountKind: (row.type as any) || 'OTHER',
            currency: (row.currency || dto.profile.baseCurrency || 'IDR').trim(),
            openingBalance: Number(row.openingBalance ?? 0) as any,
            isPaymentAccount: true,
          } as any,
        });
      }

      // Assets
      for (const row of dto.assets) {
        const name = row.name.trim();
        if (!name) continue;
        await tx.asset.create({
          data: {
            userId,
            name,
            category: (row.category || 'General').trim(),
            currentValue: Number(row.currentValue ?? 0) as any,
            note: cleanStr(row.note),
            status: 'ACTIVE' as any,
          },
        });
      }

      // Liabilities (optional)
      for (const row of dto.liabilities) {
        const name = row.name.trim();
        if (!name) continue;
        await tx.liability.create({
          data: {
            userId,
            name,
            type: row.type as any,
            outstanding: Number(row.outstanding ?? 0) as any,
            dueDate: parseDate(row.dueDate),
            status: 'ACTIVE' as any,
          },
        });
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          name: dto.profile.name.trim(),
          workspaceName: dto.profile.workspaceName.trim(),
          baseCurrency: dto.profile.baseCurrency.trim(),
          locale: dto.profile.locale,
          timezone: dto.profile.timezone.trim(),
          setupCompleted: true,
          setupFocus: dto.focus.trim(),
        },
      });

      return { ok: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}