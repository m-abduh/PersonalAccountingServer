import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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
      include: { chartAccount: true },
      orderBy: { createdAt: 'asc' },
    });

    const now = new Date();
    const tx = await this.prisma.transaction.findMany({
      where: { userId, type: 'EXPENSE' },
      select: { chartAccountId: true, amount: true, date: true },
    });

    return rows.map((b) => {
      const start = periodStart(b.periodUnit as any, b.periodValue, now);
      const spent = tx
        .filter((t) => t.chartAccountId === b.chartAccountId && new Date(t.date) >= start && new Date(t.date) <= now)
        .reduce((s, t) => s + Math.abs(n(t.amount)), 0);
      const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
      return {
        id: b.id,
        name: b.name || b.chartAccount.name,
        chartAccountId: b.chartAccountId,
        categoryId: b.chartAccountId, // legacy alias for client
        chartAccount: b.chartAccount.name,
        category: b.chartAccount.name,
        chartAccountType: b.chartAccount.type,
        periodUnit: b.periodUnit,
        periodValue: b.periodValue,
        period,
        amount: n(b.amount),
        status: b.status,
        spent,
      };
    });
  }

  private async resolveCoa(userId: string, dto: { chartAccountId?: string; categoryId?: string; chartAccountName?: string; categoryName?: string }) {
    let chartAccountId = dto.chartAccountId || dto.categoryId;
    const name = (dto.chartAccountName || dto.categoryName || '').trim();
    if (!chartAccountId && name) {
      const existing = await this.prisma.chartAccount.findFirst({ where: { userId, type: 'EXPENSE', name: { equals: name, mode: 'insensitive' as any } } });
      if (existing) return existing;
      // create expense COA with next code
      const last = await this.prisma.chartAccount.findMany({ where: { userId, type: 'EXPENSE' }, select: { code: true } });
      const used = new Set(last.map((x) => Number(String(x.code).trim())).filter((n) => Number.isInteger(n) && n >= 5001 && n < 6000));
      let codeNum = 5001; while (used.has(codeNum)) codeNum++;
      return this.prisma.chartAccount.create({ data: { userId, code: String(codeNum), name, type: 'EXPENSE', normalBalance: 'DEBIT', isActive: true } });
    }
    if (!chartAccountId) throw new BadRequestException('chartAccountId is required');
    const coa = await this.prisma.chartAccount.findFirst({ where: { id: chartAccountId, userId } });
    if (!coa) throw new NotFoundException('Chart account not found');
    if (coa.type !== 'EXPENSE') throw new BadRequestException('Budget must use an EXPENSE chart account');
    return coa;
  }

  async create(userId: string, dto: CreateBudgetDto) {
    const coa = await this.resolveCoa(userId, dto as any);
    const name = (dto.name || '').trim() || coa.name;
    const b = await this.prisma.budget.create({
      data: { userId, name, chartAccountId: coa.id, periodUnit: dto.periodUnit ?? 'MONTH', periodValue: dto.periodValue ?? 1, amount: dto.amount, status: dto.status ?? 'ON_TRACK' },
      include: { chartAccount: true },
    });
    const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
    return { id: b.id, name: b.name || b.chartAccount.name, chartAccountId: b.chartAccountId, categoryId: b.chartAccountId, chartAccount: b.chartAccount.name, category: b.chartAccount.name, chartAccountType: b.chartAccount.type, periodUnit: b.periodUnit, periodValue: b.periodValue, period, amount: n(b.amount), status: b.status, spent: 0 };
  }

  async update(userId: string, id: string, dto: UpdateBudgetDto) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.periodUnit !== undefined) data.periodUnit = dto.periodUnit;
    if (dto.periodValue !== undefined) data.periodValue = dto.periodValue;
    if (dto.amount !== undefined) data.amount = dto.amount;
    if (dto.status !== undefined) data.status = dto.status;
    if ((dto as any).chartAccountId || (dto as any).categoryId || (dto as any).chartAccountName || (dto as any).categoryName) {
      const coa = await this.resolveCoa(userId, dto as any);
      data.chartAccountId = coa.id;
    }
    const b = await this.prisma.budget.update({ where: { id }, data, include: { chartAccount: true } });
    const period = `${b.periodValue} ${b.periodUnit.toLowerCase()}${b.periodValue > 1 ? 's' : ''}`;
    return { id: b.id, name: b.name || b.chartAccount.name, chartAccountId: b.chartAccountId, categoryId: b.chartAccountId, chartAccount: b.chartAccount.name, category: b.chartAccount.name, chartAccountType: b.chartAccount.type, periodUnit: b.periodUnit, periodValue: b.periodValue, period, amount: n(b.amount), status: b.status };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.budget.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Budget not found');
    await this.prisma.budget.delete({ where: { id } });
    return { ok: true };
  }
}
