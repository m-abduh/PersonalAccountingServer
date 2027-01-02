import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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

  private async nextAssetCode(userId: string) {
    const rows = await this.prisma.chartAccount.findMany({ where: { userId, type: 'ASSET' }, select: { code: true } });
    const used = new Set(rows.map((r) => Number(String(r.code).trim())).filter((n) => Number.isInteger(n) && n >= 1001 && n < 2000));
    let code = 1101;
    while (used.has(code)) code++;
    return String(code);
  }

  async findAll(userId: string) {
    const accounts = await this.prisma.chartAccount.findMany({
      where: { userId, type: 'ASSET' as any, isPaymentAccount: true as any },
      orderBy: [{ code: 'asc' }, { createdAt: 'asc' }],
    } as any);

    const balances = await Promise.all(
      accounts.map(async (a: any) => {
        const own = await this.prisma.transaction.aggregate({
          where: { userId, accountId: a.id },
          _sum: { amount: true },
        });
        const incomingTransfers = await this.prisma.transaction.aggregate({
          where: { userId, toAccountId: a.id, type: 'TRANSFER' },
          _sum: { amount: true },
        });
        const balance = n(a.openingBalance) + n(own._sum.amount) + n(incomingTransfers._sum.amount);
        return {
          id: a.id,
          name: a.name,
          type: a.accountKind || 'OTHER',
          currency: a.currency || 'IDR',
          openingBalance: n(a.openingBalance),
          status: a.isActive ? 'ACTIVE' : 'INACTIVE',
          balance,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
          chartAccountId: a.id,
          code: a.code,
        };
      }),
    );

    return balances;
  }

  async create(userId: string, dto: CreateAccountDto) {
    const code = await this.nextAssetCode(userId);
    const a: any = await this.prisma.chartAccount.create({
      data: {
        userId,
        code,
        name: dto.name,
        type: 'ASSET' as any,
        normalBalance: 'DEBIT' as any,
        isActive: dto.status !== 'INACTIVE',
        accountKind: dto.type as any,
        currency: dto.currency || 'IDR',
        openingBalance: dto.openingBalance ?? 0,
        isPaymentAccount: true,
      } as any,
    });
    return { id: a.id, name: a.name, type: a.accountKind || dto.type, currency: a.currency, openingBalance: n(a.openingBalance), status: a.isActive ? 'ACTIVE' : 'INACTIVE', balance: n(a.openingBalance), chartAccountId: a.id, code: a.code };
  }

  async update(userId: string, id: string, dto: UpdateAccountDto) {
    const exists: any = await this.prisma.chartAccount.findFirst({ where: { id, userId, type: 'ASSET' as any } as any });
    if (!exists) throw new NotFoundException('Account not found');
    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.type !== undefined) data.accountKind = dto.type;
    if (dto.currency !== undefined) data.currency = dto.currency;
    if (dto.openingBalance !== undefined) data.openingBalance = dto.openingBalance;
    if (dto.status !== undefined) data.isActive = dto.status === 'ACTIVE';
    data.isPaymentAccount = true;
    const a: any = await this.prisma.chartAccount.update({ where: { id }, data } as any);
    const own = await this.prisma.transaction.aggregate({ where: { userId, accountId: id }, _sum: { amount: true } });
    const incoming = await this.prisma.transaction.aggregate({ where: { userId, toAccountId: id, type: 'TRANSFER' }, _sum: { amount: true } });
    return { id: a.id, name: a.name, type: a.accountKind || 'OTHER', currency: a.currency || 'IDR', openingBalance: n(a.openingBalance), status: a.isActive ? 'ACTIVE' : 'INACTIVE', balance: n(a.openingBalance) + n(own._sum.amount) + n(incoming._sum.amount), chartAccountId: a.id, code: a.code };
  }

  async remove(userId: string, id: string) {
    const exists: any = await this.prisma.chartAccount.findFirst({ where: { id, userId, type: 'ASSET' as any } as any });
    if (!exists) throw new NotFoundException('Account not found');
    const txCount = await this.prisma.transaction.count({ where: { userId, OR: [{ accountId: id }, { toAccountId: id }] } });
    if (txCount > 0) throw new BadRequestException('Cannot delete account with existing transactions');
    await this.prisma.chartAccount.delete({ where: { id } });
    return { ok: true };
  }
}
