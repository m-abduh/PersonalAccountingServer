import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateAccountDto, UpdateAccountDto } from './dto/account.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    const balances = await Promise.all(
      accounts.map(async (a) => {
        const own = await this.prisma.transaction.aggregate({
          where: { userId, accountId: a.id },
          _sum: { amount: true },
        });
        const incomingTransfers = await this.prisma.transaction.aggregate({
          where: { userId, toAccountId: a.id, type: 'TRANSFER' },
          _sum: { amount: true },
        });
        // own.amount stores signed for INCOME/EXPENSE and negative for TRANSFER out; transfers in are counted via toAccountId
        const balance = n(a.openingBalance) + n(own._sum.amount) + n(incomingTransfers._sum.amount);
        return {
          id: a.id,
          name: a.name,
          type: a.type,
          currency: a.currency,
          openingBalance: n(a.openingBalance),
          status: a.status,
          balance,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
        };
      }),
    );

    return balances;
  }

  async create(userId: string, dto: CreateAccountDto) {
    const a = await this.prisma.account.create({
      data: {
        userId,
        name: dto.name,
        type: dto.type,
        currency: dto.currency,
        openingBalance: dto.openingBalance,
        status: dto.status,
      },
    });
    return { ...a, openingBalance: n(a.openingBalance), balance: n(a.openingBalance) };
  }

  async update(userId: string, id: string, dto: UpdateAccountDto) {
    const exists = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Account not found');
    const a = await this.prisma.account.update({ where: { id }, data: dto });
    const own = await this.prisma.transaction.aggregate({ where: { userId, accountId: id }, _sum: { amount: true } });
    const incoming = await this.prisma.transaction.aggregate({ where: { userId, toAccountId: id, type: 'TRANSFER' }, _sum: { amount: true } });
    return { ...a, openingBalance: n(a.openingBalance), balance: n(a.openingBalance) + n(own._sum.amount) + n(incoming._sum.amount) };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Account not found');
    await this.prisma.transaction.deleteMany({ where: { userId, OR: [{ accountId: id }, { toAccountId: id }] } });
    await this.prisma.account.delete({ where: { id } });
    return { ok: true };
  }
}
