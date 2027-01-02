import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

function n(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const [transactions, assets, liabilities, budgets, chartAccounts] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId },
        include: { account: true, toAccount: true, chartAccount: true },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.asset.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.liability.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.budget.findMany({ where: { userId }, include: { chartAccount: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.chartAccount.findMany({ where: { userId }, orderBy: [{ code: 'asc' }] }).catch(() => []),
    ]);
    const categories = chartAccounts.map((c: any) => ({ id: c.id, name: c.name, kind: c.type === 'INCOME' ? 'INCOME' : c.type === 'EXPENSE' ? 'EXPENSE' : 'TRANSFER', type: c.type, code: c.code, normalBalance: c.normalBalance, isActive: c.isActive, isPaymentAccount: !!c.isPaymentAccount, accountKind: c.accountKind ?? null, currency: c.currency ?? 'IDR', openingBalance: n(c.openingBalance) }));

    const paymentAccounts = chartAccounts.filter((a: any) => a.type === 'ASSET' && a.isPaymentAccount);
    const accountBalances = paymentAccounts.map((a: any) => {
      const movement = transactions
        .filter((t) => t.accountId === a.id)
        .reduce((s, t) => s + n(t.amount), 0);
      const transferIn = transactions
        .filter((t) => t.toAccountId === a.id && t.type === 'TRANSFER')
        .reduce((s, t) => s + Math.abs(n(t.amount)), 0);
      return {
        id: a.id,
        name: a.name,
        type: a.accountKind || 'OTHER',
        currency: a.currency || 'IDR',
        openingBalance: n((a as any).openingBalance),
        status: a.isActive ? 'ACTIVE' : 'INACTIVE',
        balance: n((a as any).openingBalance) + movement + transferIn,
      };
    });

    const cashBank = accountBalances.reduce((s, a) => s + a.balance, 0);
    const fixedAssetsTotal = assets.reduce((s, a) => s + n(a.currentValue), 0);

    const liabilityBalances = liabilities.map((l) => {
      const bal = Math.max(0, n(l.outstanding));
      return {
        id: l.id,
        name: l.name,
        type: l.type,
        outstanding: n(l.outstanding),
        balance: bal,
        dueDate: l.dueDate ? l.dueDate.toISOString().slice(0, 10) : null,
        status: l.status,
      };
    });

    const liabilitiesTotal = liabilityBalances.reduce((s, l) => s + l.balance, 0);
    const assetsTotal = cashBank + fixedAssetsTotal;
    const netWorth = assetsTotal - liabilitiesTotal;

    const incomeTx = transactions.filter((t) => t.type === 'INCOME');
    const nonPnlExpenseNames = new Set(['Loan Repayment', 'Asset Purchase']);
    const expenseTx = transactions.filter((t) => t.type === 'EXPENSE' && !nonPnlExpenseNames.has(t.chartAccount?.name ?? ''));
    const totalIncome = incomeTx.reduce((s, t) => s + n(t.amount), 0);
    const totalExpense = expenseTx.reduce((s, t) => s + Math.abs(n(t.amount)), 0);
    const netIncome = totalIncome - totalExpense;
    const savingsRate = totalIncome > 0 ? Math.round((netIncome / totalIncome) * 100) : 0;
    const cashCoverage = liabilitiesTotal > 0 ? Number((cashBank / liabilitiesTotal).toFixed(1)) : null;

    const now = new Date();
    const months: { month: string; label: string; income: number; expense: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      months.push({
        month: monthKey(d),
        label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
        income: 0,
        expense: 0,
      });
    }
    const monthIndex = new Map(months.map((m, i) => [m.month, i]));
    for (const t of transactions) {
      const idx = monthIndex.get(monthKey(new Date(t.date)));
      if (idx === undefined) continue;
      if (t.type === 'INCOME') months[idx].income += n(t.amount);
      if (t.type === 'EXPENSE' && !nonPnlExpenseNames.has(t.chartAccount?.name ?? '')) {
        months[idx].expense += Math.abs(n(t.amount));
      }
    }

    const curKey = monthKey(now);
    const byCat = new Map<string, number>();
    for (const t of expenseTx) {
      if (monthKey(new Date(t.date)) !== curKey) continue;
      const name = t.chartAccount?.name ?? 'Other';
      byCat.set(name, (byCat.get(name) ?? 0) + Math.abs(n(t.amount)));
    }
    const palette = ['#0f766e', '#14b8a6', '#5eead4', '#99f6e4', '#d1d5db', '#f59e0b', '#f43f5e'];
    const expenseTotalForBreakdown = Array.from(byCat.values()).reduce((s, v) => s + v, 0);
    const expenseBreakdown = Array.from(byCat.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, amount], i) => ({
        label,
        amount,
        color: palette[i % palette.length],
        value: expenseTotalForBreakdown > 0 ? Math.round((amount / expenseTotalForBreakdown) * 100) : 0,
      }));

    const recentTransactions = transactions.slice(0, 5).map((t) => ({
      id: t.id,
      ref: t.ref,
      date: new Date(t.date).toISOString().slice(0, 10),
      description: t.description,
      category: t.chartAccount?.name ?? (t.type === 'TRANSFER' ? 'Transfer' : 'Uncategorized'),
      categoryId: t.chartAccountId,
      account: t.type === 'TRANSFER' && t.toAccount ? `${t.account.name} → ${t.toAccount.name}` : t.account.name,
      accountId: t.accountId,
      toAccountId: t.toAccountId,
      toAccount: t.toAccount?.name ?? null,
      type: t.type,
      amount: n(t.amount),
      status: t.status,
      note: t.note,
    }));

    const upcomingPayments = liabilityBalances
      .filter((l) => l.balance > 0)
      .map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        dueDate: l.dueDate,
        amount: l.balance,
        status: l.status,
      }))
      .sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return a.name.localeCompare(b.name);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });

    const budgetRows = budgets.map((b: any) => {
      const unit = b.periodUnit || 'MONTH';
      const val = Math.max(1, Number(b.periodValue || 1));
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      if (unit === 'DAY') start.setUTCDate(start.getUTCDate() - (val - 1));
      else if (unit === 'WEEK') start.setUTCDate(start.getUTCDate() - ((val * 7) - 1));
      else if (unit === 'MONTH') start.setUTCMonth(start.getUTCMonth() - (val - 1), 1);
      else start.setUTCFullYear(start.getUTCFullYear() - (val - 1), 0, 1);
      const spent = expenseTx
        .filter((t) => t.chartAccountId === b.chartAccountId && new Date(t.date) >= start && new Date(t.date) <= now)
        .reduce((s, t) => s + Math.abs(n(t.amount)), 0);
      const period = `${val} ${String(unit).toLowerCase()}${val > 1 ? 's' : ''}`;
      return {
        id: b.id,
        name: (b as any).name || b.chartAccount?.name || 'Budget',
        category: b.chartAccount.name,
        categoryId: b.chartAccountId,
        period,
        periodUnit: unit,
        periodValue: val,
        budget: n(b.amount),
        amount: n(b.amount),
        spent,
        status: b.status,
      };
    });

    const txMapped = transactions.map((t) => ({
      id: t.id,
      ref: t.ref,
      date: new Date(t.date).toISOString().slice(0, 10),
      description: t.description,
      category: t.chartAccount?.name ?? (t.type === 'TRANSFER' ? 'Transfer' : 'Uncategorized'),
      categoryId: t.chartAccountId,
      account: t.account.name,
      accountId: t.accountId,
      toAccountId: t.toAccountId,
      toAccount: t.toAccount?.name ?? null,
      type: t.type,
      amount: n(t.amount),
      status: t.status,
      note: t.note,
    }));

    return {
      kpis: { totalAssets: assetsTotal, totalLiabilities: liabilitiesTotal, netWorth, cashBank, totalIncome, totalExpense, netIncome, savingsRate, cashCoverage },
      accounts: accountBalances,
      assets: assets.map((a) => ({ id: a.id, name: a.name, category: a.category, value: n(a.currentValue), currentValue: n(a.currentValue), note: a.note, status: a.status })),
      liabilities: liabilityBalances,
      transactions: txMapped,
      recentTransactions,
      upcomingPayments,
      budgets: budgetRows,
      categories,
      chartAccounts,
      cashFlow: months,
      expenseBreakdown,
      accountDistribution: accountBalances.map((a, i) => ({ label: a.name, value: cashBank > 0 ? Math.round((a.balance / cashBank) * 100) : 0, color: palette[i % palette.length], balance: a.balance })),
    };
  }
}
