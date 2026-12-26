import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';

const userSelect = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  workspaceName: true,
  baseCurrency: true,
  timezone: true,
  fiscalYearStart: true,
  dateFormat: true,
  numberFormat: true,
  locale: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  me(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: userSelect });
  }

  update(userId: string, data: UpdateUserDto) {
    return this.prisma.user.update({ where: { id: userId }, data, select: userSelect });
  }
}
