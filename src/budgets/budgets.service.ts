import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateBudgetDto, UpdateBudgetDto } from './dto/budget.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const rows = await this.prisma.budget.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { createdAt: 'asc' },
    });

    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const tx = await this.prisma.transaction.findMany({
      where: { userId, type: 'EXPENSE', date: { gte: start, lt: end } },
      select: { categoryId: true, amount: true },
    });
    const spentMap = new Map<string, number>();
    for (const t of tx) {
      if (!t.categoryId) continue;
      spentMap.set(t.categoryId, (spentMap.get(t.categoryId) ?? 0) + Math.abs(n(t.amount)));
    }

    return rows.map((b) => ({
      id: b.id,
      categoryId: b.categoryId,
      category: b.category.name,
      period: b.period,
      amount: n(b.amount),
      status: b.status,
      spent: spentMap.get(b.categoryId) ?? 0,
    }));
  }

  async create(userId: string, dto: CreateBudgetDto) {
    const b = await this.prisma.budget.create({
      data: { ...dto, userId },
      include: { category: true },
    });
    return { id: b.id, categoryId: b.categoryId, category: b.category.name, period: b.period, amount: n(b.amount), status: b.status, spent: 0 };
  }

  async update(userId: string, id: string, dto: UpdateBudgetDto) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    const b = await this.prisma.budget.update({ where: { id }, data: dto, include: { category: true } });
    return { id: b.id, categoryId: b.categoryId, category: b.category.name, period: b.period, amount: n(b.amount), status: b.status };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    await this.prisma.budget.delete({ where: { id } });
    return { ok: true };
  }
}
