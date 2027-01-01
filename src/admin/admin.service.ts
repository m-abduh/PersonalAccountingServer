import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateCouponDto, CreateOrderDto, CreatePlanDto, CreatePromotionDto, CreateSubscriptionDto,
  UpdateCouponDto, UpdateOrderDto, UpdatePlanDto, UpdatePromotionDto, UpdateSettingsDto, UpdateSubscriptionDto, UpdateAdminUserDto,
} from './dto/admin.dto.js';

function n(v: Prisma.Decimal | number | null | undefined) { return v == null ? 0 : Number(v); }
function slugify(s: string) { return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'plan'; }
function orderNo() { const d = new Date(); const ymd = d.toISOString().slice(0, 10).replace(/-/g, ''); const r = String(Math.floor(Math.random() * 9000) + 1000); return `ORD-${ymd}-${r}`; }

const defaultPlans = [
  { slug: 'free-trial', name: 'Free Trial', description: 'Try all features free for 15 days.', price: 0, currency: 'USD', durationDays: 15, durationLabel: '15 days', features: ['All features', 'No credit card', '15 days access'], active: true, popular: false, badge: null, sortOrder: 1 },
  { slug: '1-month', name: '1 Month', description: 'Flexible monthly plan.', price: 8, currency: 'USD', durationDays: 30, durationLabel: '1 month', features: ['All features', 'Monthly billing', 'Cancel anytime'], active: true, popular: false, badge: null, sortOrder: 2 },
  { slug: '3-months', name: '3 Months', description: 'Build a consistent habit.', price: 21, currency: 'USD', durationDays: 90, durationLabel: '3 months', features: ['All features', 'Quarterly billing', 'Save vs monthly'], active: true, popular: false, badge: null, sortOrder: 3 },
  { slug: '6-months', name: '6 Months', description: 'More time to see real progress.', price: 36, currency: 'USD', durationDays: 180, durationLabel: '6 months', features: ['All features', '6-month billing', 'Popular choice'], active: true, popular: true, badge: 'Most popular', sortOrder: 4 },
  { slug: '1-year', name: '1 Year', description: 'Best value for committed tracking.', price: 60, currency: 'USD', durationDays: 365, durationLabel: '12 months', features: ['All features', 'Yearly billing', 'Best value'], active: true, popular: false, badge: 'Best value', sortOrder: 5 },
];

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaultPlans() {
    const count = await this.prisma.plan.count();
    if (count > 0) return;
    await this.prisma.plan.createMany({ data: defaultPlans });
  }

  private mapPlan(p: any) {
    return { ...p, price: n(p.price) };
  }

  async getPublicPlans() {
    await this.ensureDefaultPlans();
    const rows = await this.prisma.plan.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((p) => this.mapPlan(p));
  }

  async listPlans() {
    await this.ensureDefaultPlans();
    const rows = await this.prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((p) => this.mapPlan(p));
  }

  async createPlan(dto: CreatePlanDto) {
    const slug = slugify(dto.slug || dto.name);
    const row = await this.prisma.plan.create({ data: { ...dto, slug, description: dto.description ?? null, badge: dto.badge ?? null, paddleProductId: dto.paddleProductId ?? null, paddlePriceId: dto.paddlePriceId ?? null } as any });
    return this.mapPlan(row);
  }

  async updatePlan(id: string, dto: UpdatePlanDto) {
    const existing = await this.prisma.plan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Plan not found');
    const data: any = { ...dto };
    if (dto.slug || dto.name) data.slug = slugify(dto.slug || dto.name || existing.name);
    const row = await this.prisma.plan.update({ where: { id }, data });
    return this.mapPlan(row);
  }

  async deletePlan(id: string) {
    const used = await this.prisma.order.count({ where: { planId: id } });
    const subs = await this.prisma.subscription.count({ where: { planId: id } });
    if (used > 0 || subs > 0) throw new BadRequestException('Plan is in use and cannot be deleted');
    await this.prisma.plan.delete({ where: { id } });
    return { ok: true };
  }

  private mapUser(u: any) {
    const sub = u.subscriptions?.[0] ?? null;
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      plan: sub?.plan?.name ?? 'Free Trial',
      planId: sub?.planId ?? null,
      status: sub ? (sub.status === 'ACTIVE' || sub.status === 'TRIALING' ? 'active' : 'inactive') : 'active',
      joinedAt: u.createdAt.toISOString().slice(0, 10),
      country: '-',
      spend: n(u._sum?.orders?.amount ?? u.spend ?? 0),
      avatarUrl: u.avatarUrl ?? null,
    };
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: { plan: true } },
        orders: { where: { status: 'PAID' }, select: { amount: true } },
      },
    });
    return users.map((u: any) => {
      const spend = (u.orders || []).reduce((s: number, o: any) => s + n(o.amount), 0);
      return this.mapUser({ ...u, spend });
    });
  }

  async getUser(id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      include: {
        subscriptions: { orderBy: { createdAt: 'desc' }, include: { plan: true } },
        orders: { orderBy: { createdAt: 'desc' }, include: { plan: true } },
      },
    });
    if (!u) throw new NotFoundException('User not found');
    const spend = (u.orders || []).filter((o: any) => o.status === 'PAID').reduce((s: number, o: any) => s + n(o.amount), 0);
    const notes = await this.prisma.adminNote.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' } });
    return {
      user: this.mapUser({ ...u, spend, subscriptions: u.subscriptions.slice(0, 1) }),
      subscriptions: u.subscriptions.map((s: any) => this.mapSubscription({ ...s, user: u })),
      orders: u.orders.map((o: any) => this.mapOrder({ ...o, user: u })),
      notes: notes.map((x) => ({ id: x.id, text: x.text, at: x.createdAt.toISOString().slice(0, 16).replace('T', ' ') })),
    };
  }

  async updateUser(id: string, dto: UpdateAdminUserDto, authorId?: string) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    if (dto.name || dto.role) {
      await this.prisma.user.update({ where: { id }, data: { ...(dto.name ? { name: dto.name } : {}), ...(dto.role ? { role: dto.role } : {}) } as any });
    }
    if (dto.planId !== undefined || dto.status !== undefined) {
      const current = await this.prisma.subscription.findFirst({ where: { userId: id }, orderBy: { createdAt: 'desc' } });
      if (dto.planId) {
        const plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
        if (!plan) throw new BadRequestException('Invalid plan');
        const start = new Date();
        const end = new Date(start); end.setDate(end.getDate() + plan.durationDays);
        const status = dto.status === 'INACTIVE' ? 'INACTIVE' : (plan.slug === 'free-trial' ? 'TRIALING' : 'ACTIVE');
        if (current) {
          await this.prisma.subscription.update({ where: { id: current.id }, data: { planId: plan.id, status: status as any, startDate: start, endDate: end } });
        } else {
          await this.prisma.subscription.create({ data: { userId: id, planId: plan.id, status: status as any, startDate: start, endDate: end, provider: 'MANUAL' } as any });
        }
      } else if (current && dto.status) {
        await this.prisma.subscription.update({ where: { id: current.id }, data: { status: (dto.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE') as any } });
      }
    }
    return this.getUser(id);
  }

  async addUserNote(userId: string, text: string, authorId?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');
    const note = await this.prisma.adminNote.create({ data: { userId, text, authorId: authorId ?? null } as any });
    return { id: note.id, text: note.text, at: note.createdAt.toISOString().slice(0, 16).replace('T', ' ') };
  }

  private mapOrder(o: any) {
    return {
      id: o.id,
      orderNo: o.orderNo,
      customer: o.customerName,
      email: o.customerEmail,
      plan: o.plan?.name ?? '-',
      amount: n(o.amount),
      status: String(o.status).toLowerCase(),
      method: o.provider === 'PADDLE' ? 'Paddle' : 'Manual',
      createdAt: o.createdAt.toISOString().slice(0, 16).replace('T', ' '),
      invoiceUrl: o.invoiceUrl ?? null,
    };
  }

  async listOrders() {
    const rows = await this.prisma.order.findMany({ orderBy: { createdAt: 'desc' }, include: { plan: true, user: true } });
    return rows.map((o) => this.mapOrder(o));
  }

  async createOrder(dto: CreateOrderDto) {
    let plan = null as any;
    if (dto.planId) {
      plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
      if (!plan) throw new BadRequestException('Invalid plan');
    }
    let user = null as any;
    if (dto.userId) {
      user = await this.prisma.user.findUnique({ where: { id: dto.userId } });
      if (!user) throw new BadRequestException('Invalid user');
    }
    const row = await this.prisma.order.create({
      data: {
        orderNo: orderNo(),
        userId: user?.id ?? null,
        planId: plan?.id ?? null,
        customerName: dto.customerName,
        customerEmail: dto.customerEmail,
        amount: dto.amount,
        currency: dto.currency || 'USD',
        status: dto.status as any,
        provider: dto.provider as any,
        paidAt: dto.status === 'PAID' ? new Date() : null,
      } as any,
      include: { plan: true, user: true },
    });
    return this.mapOrder(row);
  }

  async updateOrder(id: string, dto: UpdateOrderDto) {
    const existing = await this.prisma.order.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Order not found');
    const row = await this.prisma.order.update({
      where: { id },
      data: { ...(dto.status ? { status: dto.status as any, paidAt: dto.status === 'PAID' ? existing.paidAt ?? new Date() : existing.paidAt } : {}) },
      include: { plan: true, user: true },
    });
    return this.mapOrder(row);
  }

  private mapSubscription(s: any) {
    const status = String(s.status).toLowerCase();
    return {
      id: s.id,
      customer: s.user?.name ?? '-',
      email: s.user?.email ?? '-',
      plan: s.plan?.name ?? '-',
      planId: s.planId,
      userId: s.userId,
      status: status === 'active' || status === 'trialing' ? 'active' : 'inactive',
      rawStatus: status,
      startDate: s.startDate.toISOString().slice(0, 10),
      endDate: s.endDate ? s.endDate.toISOString().slice(0, 10) : '-',
      autoRenew: !!s.autoRenew,
      provider: s.provider,
    };
  }

  async listSubscriptions() {
    const rows = await this.prisma.subscription.findMany({ orderBy: { createdAt: 'desc' }, include: { user: true, plan: true } });
    return rows.map((s) => this.mapSubscription(s));
  }

  async createSubscription(dto: CreateSubscriptionDto) {
    const user = await this.prisma.user.findUnique({ where: { id: dto.userId } });
    if (!user) throw new BadRequestException('Invalid user');
    const plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
    if (!plan) throw new BadRequestException('Invalid plan');
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : (() => { const d = new Date(startDate); d.setDate(d.getDate() + plan.durationDays); return d; })();
    const row = await this.prisma.subscription.create({
      data: { userId: dto.userId, planId: dto.planId, status: dto.status as any, startDate, endDate, autoRenew: dto.autoRenew, provider: 'MANUAL' } as any,
      include: { user: true, plan: true },
    });
    return this.mapSubscription(row);
  }

  async updateSubscription(id: string, dto: UpdateSubscriptionDto) {
    const existing = await this.prisma.subscription.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Subscription not found');
    let endDate = dto.endDate === undefined ? undefined : dto.endDate ? new Date(dto.endDate) : null;
    let startDate = dto.startDate ? new Date(dto.startDate) : undefined;
    let planId = dto.planId;
    if (dto.planId) {
      const plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
      if (!plan) throw new BadRequestException('Invalid plan');
      if (!dto.endDate) {
        const base = startDate ?? existing.startDate;
        const d = new Date(base); d.setDate(d.getDate() + plan.durationDays); endDate = d;
      }
    }
    const row = await this.prisma.subscription.update({
      where: { id },
      data: { ...(planId ? { planId } : {}), ...(dto.status ? { status: dto.status as any } : {}), ...(startDate ? { startDate } : {}), ...(endDate !== undefined ? { endDate } : {}), ...(dto.autoRenew !== undefined ? { autoRenew: dto.autoRenew } : {}) } as any,
      include: { user: true, plan: true },
    });
    return this.mapSubscription(row);
  }

  async listCoupons() {
    const rows = await this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((c) => ({ ...c, value: n(c.value), type: String(c.type).toLowerCase(), status: String(c.status).toLowerCase(), expiresAt: c.expiresAt ? c.expiresAt.toISOString().slice(0, 10) : '' }));
  }
  async createCoupon(dto: CreateCouponDto) {
    const row = await this.prisma.coupon.create({ data: { ...dto, code: dto.code.toUpperCase().trim(), expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null } as any });
    return { ...row, value: n(row.value), type: String(row.type).toLowerCase(), status: String(row.status).toLowerCase(), expiresAt: row.expiresAt ? row.expiresAt.toISOString().slice(0, 10) : '' };
  }
  async updateCoupon(id: string, dto: UpdateCouponDto) {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Coupon not found');
    const row = await this.prisma.coupon.update({ where: { id }, data: { ...dto, ...(dto.code ? { code: dto.code.toUpperCase().trim() } : {}), ...(dto.expiresAt !== undefined ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null } : {}) } as any });
    return { ...row, value: n(row.value), type: String(row.type).toLowerCase(), status: String(row.status).toLowerCase(), expiresAt: row.expiresAt ? row.expiresAt.toISOString().slice(0, 10) : '' };
  }
  async deleteCoupon(id: string) { await this.prisma.coupon.delete({ where: { id } }); return { ok: true }; }

  async getActivePromotions() {
    const today = new Date();
    const rows = await this.prisma.promotion.findMany({
      where: {
        status: 'ACTIVE',
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: today } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: today } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((p: any) => ({ ...p, status: String(p.status).toLowerCase(), startsAt: p.startsAt ? p.startsAt.toISOString().slice(0, 10) : '', endsAt: p.endsAt ? p.endsAt.toISOString().slice(0, 10) : '' }));
  }

  async listPromotions() {
    const rows = await this.prisma.promotion.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((p) => ({ ...p, status: String(p.status).toLowerCase(), startsAt: p.startsAt ? p.startsAt.toISOString().slice(0, 10) : '', endsAt: p.endsAt ? p.endsAt.toISOString().slice(0, 10) : '' }));
  }
  async createPromotion(dto: CreatePromotionDto) {
    const row = await this.prisma.promotion.create({ data: { ...dto, startsAt: dto.startsAt ? new Date(dto.startsAt) : null, endsAt: dto.endsAt ? new Date(dto.endsAt) : null } as any });
    return { ...row, status: String(row.status).toLowerCase(), startsAt: row.startsAt ? row.startsAt.toISOString().slice(0, 10) : '', endsAt: row.endsAt ? row.endsAt.toISOString().slice(0, 10) : '' };
  }
  async updatePromotion(id: string, dto: UpdatePromotionDto) {
    const existing = await this.prisma.promotion.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Promotion not found');
    const row = await this.prisma.promotion.update({ where: { id }, data: { ...dto, ...(dto.startsAt !== undefined ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null } : {}), ...(dto.endsAt !== undefined ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null } : {}) } as any });
    return { ...row, status: String(row.status).toLowerCase(), startsAt: row.startsAt ? row.startsAt.toISOString().slice(0, 10) : '', endsAt: row.endsAt ? row.endsAt.toISOString().slice(0, 10) : '' };
  }
  async deletePromotion(id: string) { await this.prisma.promotion.delete({ where: { id } }); return { ok: true }; }

  async getSettings() {
    const row = await this.prisma.adminSetting.findUnique({ where: { key: 'app' } });
    const value = (row?.value as any) || {};
    return { maintenance: !!value.maintenance };
  }
  async updateSettings(dto: UpdateSettingsDto) {
    const current = await this.getSettings();
    const next = { ...current, ...dto };
    await this.prisma.adminSetting.upsert({ where: { key: 'app' }, create: { key: 'app', value: next as any }, update: { value: next as any } });
    return next;
  }

  async getDashboard() {
    const [users, paidOrders, activeSubs, orders, recentUsers, recentOrders] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.order.findMany({ where: { status: 'PAID' }, select: { amount: true, createdAt: true } }),
      this.prisma.subscription.count({ where: { status: { in: ['ACTIVE', 'TRIALING'] as any } } }),
      this.prisma.order.findMany({ select: { status: true, amount: true, createdAt: true, planId: true, plan: { select: { name: true } } } }),
      this.prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 5, include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: { plan: true } } } }),
      this.prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 5, include: { plan: true } }),
    ]);

    const revenue = paidOrders.reduce((s, o) => s + n(o.amount), 0);
    const ordersByStatus = ['paid', 'pending', 'failed', 'refunded'].map((s) => ({ status: s, count: orders.filter((o) => String(o.status).toLowerCase() === s).length }));
    const byDay: Record<string, { revenue: number; orders: number; users: number }> = {};
    for (const o of paidOrders) { const k = o.createdAt.toISOString().slice(0, 10); byDay[k] = byDay[k] || { revenue: 0, orders: 0, users: 0 }; byDay[k].revenue += n(o.amount); byDay[k].orders += 1; }
    const newUsers = await this.prisma.user.findMany({ select: { createdAt: true } });
    for (const u of newUsers) { const k = u.createdAt.toISOString().slice(0, 10); byDay[k] = byDay[k] || { revenue: 0, orders: 0, users: 0 }; byDay[k].users += 1; }
    const daily = Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }));

    return {
      kpis: { totalRevenue: revenue, totalUsers: users, activeSubscriptions: activeSubs, totalOrders: orders.length },
      ordersByStatus,
      daily,
      recentOrders: recentOrders.map((o) => this.mapOrder(o)),
      recentUsers: recentUsers.map((u: any) => this.mapUser({ ...u, subscriptions: u.subscriptions })),
    };
  }
}
