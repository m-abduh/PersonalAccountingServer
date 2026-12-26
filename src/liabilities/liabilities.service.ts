import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateLiabilityDto, UpdateLiabilityDto } from './dto/liability.dto.js';

function n(v: Prisma.Decimal | number | null | undefined): number { return v == null ? 0 : Number(v); }

@Injectable()
export class LiabilitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const rows = await this.prisma.liability.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map((l) => ({
      ...l,
      outstanding: n(l.outstanding),
      dueDate: l.dueDate ? l.dueDate.toISOString().slice(0, 10) : null,
    }));
  }

  async create(userId: string, dto: CreateLiabilityDto) {
    const l = await this.prisma.liability.create({
      data: { ...dto, userId, dueDate: dto.dueDate ? new Date(dto.dueDate) : null },
    });
    return { ...l, outstanding: n(l.outstanding), dueDate: l.dueDate ? l.dueDate.toISOString().slice(0, 10) : null };
  }

  async update(userId: string, id: string, dto: UpdateLiabilityDto) {
    const exists = await this.prisma.liability.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Liability not found');
    const l = await this.prisma.liability.update({
      where: { id },
      data: { ...dto, dueDate: dto.dueDate === undefined ? undefined : (dto.dueDate ? new Date(dto.dueDate) : null) },
    });
    return { ...l, outstanding: n(l.outstanding), dueDate: l.dueDate ? l.dueDate.toISOString().slice(0, 10) : null };
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.liability.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('Liability not found');
    await this.prisma.liability.delete({ where: { id } });
    return { ok: true };
  }
}
