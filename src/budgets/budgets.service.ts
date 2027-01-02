import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateBudgetDto, UpdateBudgetDto } from './dto/budget.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

function periodStart(unit: 'DAY'|'WEEK'|'MONTH'|'YEAR', value: number, now: Date) {
  const v = Math.max(1, Math.floor(value || 1));
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (unit === 'DAY') start.setUTCDate(start.getUTCDate() - (v - 1));
  else if (unit === 'WEEK') start.setUTCDate(start.getUTCDate() - ((v * 7) - 1));
  else if (unit === 'MONTH') start.setUTCMonth(start.getUTCMonth() - (v - 1), 1);
  else start.setUTCFullYear(start.getUTCFullYear() - (v - 1), 0, 1);
  return start;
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
    const tx = await this.prisma.transaction.findMany({
      where: { userId, type: 'EXPENSE' },
      select: { categoryId: true, amount: true, date: true },
    });

    return rows.map((b) => {
      const start = periodStart(b.periodUnit as any, b.periodValue, now);
      const spent = tx
        .filter((t) => t.categoryId === b.categoryId && new Date(t.date) >= start && new Date(t.date) <= now)
        .reduce((s, t) => s + Math.abs(n(t.amount)), 0);
      return {
        id: b.id,
        categoryId: b.categoryId,
        category: b.category.name,
        periodUnit: b.periodUnit,
        periodValue: b.periodValue,
        period: `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`,
        amount: n(b.amount),
        status: b.status,
        spent,
      };
    });
  }

  async create(userId: string, dto: CreateBudgetDto) {
    const b = await this.prisma.budget.create({
      data: { ...dto, userId },
      include: { category: true },
    });
    return { id: b.id, categoryId: b.categoryId, category: b.category.name, periodUnit: b.periodUnit, periodValue: b.periodValue, period: `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`, amount: n(b.amount), status: b.status, spent: 0 };
  }

  async update(userId: string, id: string, dto: UpdateBudgetDto) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    const b = await this.prisma.budget.update({ where: { id }, data: dto, include: { category: true } });
    return { id: b.id, categoryId: b.categoryId, category: b.category.name, periodUnit: b.periodUnit, periodValue: b.periodValue, period: `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`, amount: n(b.amount), status: b.status };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    await this.prisma.budget.delete({ where: { id } });
    return { ok: true };
  }
}
