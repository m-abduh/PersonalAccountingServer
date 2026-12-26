import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateCoaDto, UpdateCoaDto } from './dto/coa.dto.js';

@Injectable()
export class CoaService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(userId: string) {
    return this.prisma.chartAccount.findMany({
      where: { userId },
      orderBy: [{ code: 'asc' }],
    });
  }

  create(userId: string, dto: CreateCoaDto) {
    return this.prisma.chartAccount.create({ data: { ...dto, userId } });
  }

  async update(userId: string, id: string, dto: UpdateCoaDto) {
    const exists = await this.prisma.chartAccount.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('COA account not found');
    return this.prisma.chartAccount.update({ where: { id }, data: dto });
  }

  async remove(userId: string, id: string) {
    const exists = await this.prisma.chartAccount.findFirst({ where: { id, userId } });
    if (!exists) throw new NotFoundException('COA account not found');
    await this.prisma.chartAccount.delete({ where: { id } });
    return { ok: true };
  }
}
