import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service.js';

function n(v: any) { const x = Number(v); return Number.isFinite(x) ? x : 0; }

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  verifySignature(rawBody: string, signatureHeader?: string) {
    const secret = this.config.get<string>('PADDLE_WEBHOOK_SECRET') || '';
    if (!secret) throw new BadRequestException('PADDLE_WEBHOOK_SECRET is not configured');
    if (!signatureHeader || !signatureHeader.includes(';')) throw new BadRequestException('Invalid Paddle-Signature');
    const parts = Object.fromEntries(signatureHeader.split(';').map((p) => {
      const [k, ...rest] = p.split('=');
      return [k, rest.join('=')];
    }));
    const ts = parts['ts'];
    const h1 = parts['h1'];
    if (!ts || !h1) throw new BadRequestException('Invalid Paddle-Signature');
    const signedPayload = `${ts}:${rawBody}`;
    const computed = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
    const ok = computed.length === h1.length && timingSafeEqual(Buffer.from(computed), Buffer.from(h1));
    if (!ok) throw new BadRequestException('Invalid webhook signature');
  }

  private asDate(v: any): Date | null {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private mapSubStatus(s?: string) {
    const v = String(s || '').toLowerCase();
    if (v === 'active') return 'ACTIVE';
    if (v === 'trialing') return 'TRIALING';
    if (v === 'past_due') return 'PAST_DUE';
    if (v === 'canceled' || v === 'cancelled') return 'CANCELED';
    if (v === 'paused') return 'INACTIVE';
    return 'INACTIVE';
  }

  private mapOrderStatus(s?: string) {
    const v = String(s || '').toLowerCase();
    if (v === 'completed' || v === 'paid' || v === 'billed') return 'PAID';
    if (v === 'canceled' || v === 'cancelled') return 'FAILED';
    if (v === 'past_due') return 'PENDING';
    return 'PENDING';
  }

  async handleEvent(event: any) {
    const type = String(event?.event_type || event?.type || '');
    const data = event?.data || {};
    this.logger.log(`Paddle event: ${type || 'unknown'}`);

    if (type.startsWith('subscription.')) {
      await this.upsertSubscriptionFromPaddle(data);
      return { ok: true };
    }
    if (type.startsWith('transaction.')) {
      await this.upsertOrderFromPaddle(data);
      // also sync subscription if present
      if (data.subscription_id) {
        // transaction payload may include subscription snapshot; safe to upsert minimal link via order
      }
      return { ok: true };
    }
    return { ok: true, ignored: true };
  }

  private async resolvePlan(data: any) {
    const priceId = data?.items?.[0]?.price?.id || data?.items?.[0]?.price_id || data?.price_id || null;
    const productId = data?.items?.[0]?.price?.product_id || data?.product_id || null;
    if (priceId) {
      const byPrice = await this.prisma.plan.findFirst({ where: { paddlePriceId: String(priceId) } });
      if (byPrice) return byPrice;
    }
    if (productId) {
      const byProduct = await this.prisma.plan.findFirst({ where: { paddleProductId: String(productId) } });
      if (byProduct) return byProduct;
    }
    // fallback: try custom_data.planSlug
    const slug = data?.custom_data?.planSlug || data?.custom_data?.plan_slug;
    if (slug) {
      const bySlug = await this.prisma.plan.findFirst({ where: { slug: String(slug) } });
      if (bySlug) return bySlug;
    }
    return null;
  }

  private async resolveUser(data: any) {
    const email = data?.customer?.email || data?.customer_email || data?.billing_details?.email || null;
    const paddleCustomerId = data?.customer_id || data?.customer?.id || null;
    if (paddleCustomerId) {
      const byPaddle = await this.prisma.user.findFirst({ where: { paddleCustomerId: String(paddleCustomerId) } });
      if (byPaddle) return byPaddle;
    }
    if (email) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: String(email).toLowerCase() } }).catch(() => null);
      if (byEmail) {
        if (paddleCustomerId && !byEmail.paddleCustomerId) {
          await this.prisma.user.update({ where: { id: byEmail.id }, data: { paddleCustomerId: String(paddleCustomerId) } as any }).catch(() => null);
          return { ...byEmail, paddleCustomerId: String(paddleCustomerId) };
        }
        return byEmail;
      }
    }
    return null;
  }

  private async ensureTrialForUser(userId: string) {
    const active = await this.prisma.subscription.findFirst({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] as any } },
      orderBy: { createdAt: 'desc' },
    });
    if (active) return active;
    const any = await this.prisma.subscription.findFirst({ where: { userId } });
    if (any) return any;
    let plan = await this.prisma.plan.findFirst({ where: { slug: 'free-trial' } });
    if (!plan) plan = await this.prisma.plan.findFirst({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    if (!plan) {
      plan = await this.prisma.plan.create({ data: { slug: 'free-trial', name: 'Free Trial', description: 'Try all features free for 15 days.', price: 0 as any, currency: 'USD', durationDays: 15, durationLabel: '15 days', features: ['All features'], active: true, popular: false, sortOrder: 1 } as any });
    }
    const start = new Date();
    const end = new Date(start); end.setDate(end.getDate() + (plan.durationDays || 15));
    return this.prisma.subscription.create({ data: { userId, planId: plan.id, status: (plan.slug === 'free-trial' ? 'TRIALING' : 'ACTIVE') as any, provider: 'MANUAL' as any, startDate: start, endDate: end, autoRenew: false } as any });
  }

  async upsertSubscriptionFromPaddle(data: any) {
    const paddleSubscriptionId = data?.id ? String(data.id) : null;
    if (!paddleSubscriptionId) return null;
    const plan = await this.resolvePlan(data);
    const user = await this.resolveUser(data);
    if (!user || !plan) {
      this.logger.warn(`Subscription ${paddleSubscriptionId} skipped (user/plan unresolved)`);
      return null;
    }
    const existingByPaddle = await this.prisma.subscription.findUnique({ where: { paddleSubscriptionId } });
    let startDate = this.asDate(data?.started_at) || this.asDate(data?.first_billed_at) || new Date();
    let endDate = this.asDate(data?.current_billing_period?.ends_at) || this.asDate(data?.next_billed_at) || (() => { const d = new Date(startDate); d.setDate(d.getDate() + plan.durationDays); return d; })();

    // Ensure user has trial; stack paid plans after active trial ends.
    await this.ensureTrialForUser(user.id).catch(() => null);
    if (!existingByPaddle && plan.slug !== 'free-trial' && n(plan.price) > 0) {
      const trial = await this.prisma.subscription.findFirst({
        where: { userId: user.id, status: { in: ['ACTIVE', 'TRIALING'] as any }, endDate: { gt: new Date() } },
        include: { plan: true },
        orderBy: { endDate: 'desc' },
      });
      if (trial && (trial.plan?.slug === 'free-trial' || n(trial.plan?.price) === 0) && trial.endDate) {
        startDate = new Date(trial.endDate);
        endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + (plan.durationDays || 30));
      }
    } else if (existingByPaddle?.startDate && existingByPaddle?.endDate) {
      // Preserve previously stacked schedule on updates.
      const wasStacked = existingByPaddle.startDate > new Date(existingByPaddle.createdAt.getTime() + 60_000);
      if (wasStacked) {
        startDate = existingByPaddle.startDate;
        endDate = existingByPaddle.endDate;
      }
    }

    const status = this.mapSubStatus(data?.status);
    const autoRenew = !data?.scheduled_change && String(data?.status).toLowerCase() === 'active';
    const payload: any = {
      userId: user.id,
      planId: plan.id,
      status,
      provider: 'PADDLE',
      paddleSubscriptionId,
      paddleCustomerId: data?.customer_id ? String(data.customer_id) : (user as any).paddleCustomerId ?? null,
      startDate,
      endDate,
      autoRenew,
      canceledAt: this.asDate(data?.canceled_at),
    };
    const row = await this.prisma.subscription.upsert({
      where: { paddleSubscriptionId },
      create: payload,
      update: payload,
    });
    if (payload.paddleCustomerId && !(user as any).paddleCustomerId) {
      await this.prisma.user.update({ where: { id: user.id }, data: { paddleCustomerId: payload.paddleCustomerId } as any }).catch(() => null);
    }
    return row;
  }

  async upsertOrderFromPaddle(data: any) {
    const paddleTransactionId = data?.id ? String(data.id) : null;
    if (!paddleTransactionId) return null;
    const plan = await this.resolvePlan(data);
    const user = await this.resolveUser(data);
    const sub = data?.subscription_id ? await this.prisma.subscription.findFirst({ where: { paddleSubscriptionId: String(data.subscription_id) } }) : null;
    const amount = data?.details?.totals?.total ? n(data.details.totals.total) / 100 : (data?.total ? n(data.total) / 100 : n(data?.details?.totals?.grand_total) / 100);
    const currency = data?.currency_code || data?.details?.totals?.currency_code || 'USD';
    const status = this.mapOrderStatus(data?.status);
    const payload: any = {
      orderNo: data?.invoice_number ? String(data.invoice_number) : `PDL-${paddleTransactionId.slice(-8).toUpperCase()}`,
      userId: user?.id ?? null,
      planId: plan?.id ?? null,
      subscriptionId: sub?.id ?? null,
      customerName: data?.customer?.name || user?.name || data?.billing_details?.name || 'Customer',
      customerEmail: data?.customer?.email || user?.email || data?.billing_details?.email || 'unknown@example.com',
      amount,
      currency,
      status,
      provider: 'PADDLE',
      paddleTransactionId,
      paddleInvoiceId: data?.invoice_id ? String(data.invoice_id) : null,
      invoiceUrl: data?.checkout?.url || data?.invoice_url || null,
      paidAt: status === 'PAID' ? (this.asDate(data?.billed_at) || new Date()) : null,
    };
    const existing = await this.prisma.order.findUnique({ where: { paddleTransactionId } });
    if (existing) {
      return this.prisma.order.update({ where: { paddleTransactionId }, data: payload });
    }
    return this.prisma.order.create({ data: payload });
  }
}
