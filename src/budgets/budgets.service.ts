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
      const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
      return {
        id: b.id,
        name: b.name || b.category.name,
        categoryId: b.categoryId,
        category: b.category.name,
        periodUnit: b.periodUnit,
        periodValue: b.periodValue,
        period,
        amount: n(b.amount),
        status: b.status,
        spent,
      };
    });
  }

  async create(userId: string, dto: CreateBudgetDto) {
    let categoryId = dto.categoryId;
    let categoryName = dto.categoryName?.trim();
    if (!categoryId && categoryName) {
      const existing = await this.prisma.category.findFirst({ where: { userId, kind: 'EXPENSE', name: { equals: categoryName, mode: 'insensitive' as any } } });
      const cat = existing ?? await this.prisma.category.create({ data: { userId, name: categoryName, kind: 'EXPENSE' } });
      categoryId = cat.id;
      categoryName = cat.name;
    }
    if (!categoryId) throw new NotFoundException('Category not found');
    const cat = categoryName ? { name: categoryName } : await this.prisma.category.findFirst({ where: { id: categoryId, userId } });
    const name = (dto.name || '').trim() || categoryName || cat?.name || 'Budget';
    const b = await this.prisma.budget.create({
      data: { userId, name, categoryId, periodUnit: dto.periodUnit ?? 'MONTH', periodValue: dto.periodValue ?? 1, amount: dto.amount, status: dto.status ?? 'ON_TRACK' },
      include: { category: true },
    });
    const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
    return { id: b.id, name: b.name || b.category.name, categoryId: b.categoryId, category: b.category.name, periodUnit: b.periodUnit, periodValue: b.periodValue, period, amount: n(b.amount), status: b.status, spent: 0 };
  }

  async update(userId: string, id: string, dto: UpdateBudgetDto) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    let categoryId = dto.categoryId;
    if (!categoryId && dto.categoryName) {
      const categoryName = dto.categoryName.trim();
      const existing = await this.prisma.category.findFirst({ where: { userId, kind: 'EXPENSE', name: { equals: categoryName, mode: 'insensitive' as any } } });
      const cat = existing ?? await this.prisma.category.create({ data: { userId, name: categoryName, kind: 'EXPENSE' } });
      categoryId = cat.id;
    }
    const data: any = { ...dto };
    if (categoryId) data.categoryId = categoryId;
    delete data.categoryName;
    if (typeof data.name === 'string') data.name = data.name.trim();
    const b = await this.prisma.budget.update({ where: { id }, data, include: { category: true } });
    const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
    return { id: b.id, name: b.name || b.category.name, categoryId: b.categoryId, category: b.category.name, periodUnit: b.periodUnit, periodValue: b.periodValue, period, amount: n(b.amount), status: b.status };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    await this.prisma.budget.delete({ where: { id } });
    return { ok: true };
  }
}
