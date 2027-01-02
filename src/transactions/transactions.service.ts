import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateTransactionDto, UpdateTransactionDto } from './dto/transaction.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

function mapTx(t: {
  id: string;
  ref: string | null;
  date: Date;
  description: string;
  note: string | null;
  type: string;
  status: string;
  amount: Prisma.Decimal | number;
  accountId: string;
  toAccountId: string | null;
  chartAccountId: string | null;
  createdAt: Date;
  account: { name: string } | null;
  toAccount: { name: string } | null;
  chartAccount: { name: string; type: string } | null;
}) {
  return {
    id: t.id,
    ref: t.ref,
    date: t.date.toISOString().slice(0, 10),
    description: t.description,
    note: t.note,
    type: t.type,
    status: t.status,
    amount: n(t.amount),
    accountId: t.accountId,
    account: t.account?.name ?? null,
    toAccountId: t.toAccountId,
    toAccount: t.toAccount?.name ?? null,
    chartAccountId: t.chartAccountId,
    categoryId: t.chartAccountId,
    chartAccount: t.chartAccount?.name ?? null,
    category: t.chartAccount?.name ?? null,
    createdAt: t.createdAt,
  };
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const rows = await this.prisma.transaction.findMany({
      where: { userId },
      include: { account: true, toAccount: true, chartAccount: true },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapTx);
  }

  private normalize(dto: CreateTransactionDto) {
    if (dto.type === 'TRANSFER') {
      if (!dto.toAccountId) throw new BadRequestException('toAccountId is required for transfer');
      if (dto.toAccountId === dto.accountId) throw new BadRequestException('Transfer accounts must differ');
      return { ...dto, amount: -Math.abs(dto.amount), chartAccountId: dto.chartAccountId ?? dto.categoryId ?? null };
    }
    if (dto.type === 'EXPENSE') {
      return { ...dto, amount: -Math.abs(dto.amount), toAccountId: null, chartAccountId: dto.chartAccountId ?? dto.categoryId ?? null };
    }
    return { ...dto, amount: Math.abs(dto.amount), toAccountId: null, chartAccountId: dto.chartAccountId ?? dto.categoryId ?? null };
  }

  private async validateRefs(userId: string, data: { accountId: string; toAccountId?: string | null; chartAccountId?: string | null; type?: string }) {
    const account = await this.prisma.chartAccount.findFirst({ where: { id: data.accountId, userId } as any });
    if (!account) throw new BadRequestException('Invalid account');
    if ((account as any).type !== 'ASSET') throw new BadRequestException('Payment account must be an ASSET COA account');
    if (data.toAccountId) {
      const to = await this.prisma.chartAccount.findFirst({ where: { id: data.toAccountId, userId } as any });
      if (!to) throw new BadRequestException('Invalid destination account');
      if ((to as any).type !== 'ASSET') throw new BadRequestException('Destination account must be an ASSET COA account');
    }
    if (data.chartAccountId) {
      const coa = await this.prisma.chartAccount.findFirst({ where: { id: data.chartAccountId, userId } });
      if (!coa) throw new BadRequestException('Invalid chart account');
      if (data.type === 'INCOME' && coa.type !== 'INCOME') throw new BadRequestException('Income transaction must use an INCOME chart account');
      if (data.type === 'EXPENSE' && coa.type !== 'EXPENSE') throw new BadRequestException('Expense transaction must use an EXPENSE chart account');
    }
  }

  async create(userId: string, dto: CreateTransactionDto) {
    const data = this.normalize(dto);
    await this.validateRefs(userId, data);
    const count = await this.prisma.transaction.count({ where: { userId } });
    const ref = `TRX-${String(count + 1).padStart(4, '0')}`;

    const created = await this.prisma.transaction.create({
      data: {
        userId,
        accountId: data.accountId,
        toAccountId: data.toAccountId ?? null,
        chartAccountId: data.chartAccountId ?? null,
        type: data.type,
        amount: data.amount,
        date: new Date(data.date),
        description: data.description,
        note: data.note ?? null,
        status: data.status ?? 'POSTED',
        ref,
      },
      include: { account: true, toAccount: true, chartAccount: true },
    });
    return mapTx(created);
  }

  async update(userId: string, id: string, dto: UpdateTransactionDto) {
    const exists = await this.prisma.transaction.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Transaction not found');

    const merged: CreateTransactionDto = {
      accountId: dto.accountId ?? exists.accountId,
      toAccountId: dto.toAccountId === undefined ? exists.toAccountId : dto.toAccountId,
      chartAccountId: (dto as any).chartAccountId === undefined ? ((dto as any).categoryId === undefined ? exists.chartAccountId : (dto as any).categoryId) : (dto as any).chartAccountId,
      type: (dto.type ?? exists.type) as CreateTransactionDto['type'],
      amount: dto.amount ?? Math.abs(n(exists.amount)),
      date: dto.date ?? exists.date.toISOString().slice(0, 10),
      description: dto.description ?? exists.description,
      note: dto.note === undefined ? exists.note : dto.note,
      status: (dto.status ?? exists.status) as CreateTransactionDto['status'],
    };
    const data = this.normalize(merged);
    await this.validateRefs(userId, data);

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: {
        accountId: data.accountId,
        toAccountId: data.toAccountId ?? null,
        chartAccountId: data.chartAccountId ?? null,
        type: data.type,
        amount: data.amount,
        date: new Date(data.date),
        description: data.description,
        note: data.note ?? null,
        status: data.status ?? 'POSTED',
      },
      include: { account: true, toAccount: true, chartAccount: true },
    });
    return mapTx(updated);
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.transaction.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Transaction not found');
    await this.prisma.transaction.delete({ where: { id } });
    return { ok: true };
  }
}
