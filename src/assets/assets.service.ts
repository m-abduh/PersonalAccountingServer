import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateAssetDto, UpdateAssetDto } from './dto/asset.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number { return v == null ? 0 : Number(v); }

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const rows = await this.prisma.asset.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map((a) => ({ ...a, currentValue: n(a.currentValue) }));
  }

  async create(userId: string, dto: CreateAssetDto) {
    const a = await this.prisma.asset.create({ data: { ...dto, userId } });
    return { ...a, currentValue: n(a.currentValue) };
  }

  async update(userId: string, id: string, dto: UpdateAssetDto) {
    const exists = await this.prisma.asset.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Asset not found');
    const a = await this.prisma.asset.update({ where: { id }, data: dto });
    return { ...a, currentValue: n(a.currentValue) };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.asset.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Asset not found');
    await this.prisma.asset.delete({ where: { id } });
    return { ok: true };
  }
}
