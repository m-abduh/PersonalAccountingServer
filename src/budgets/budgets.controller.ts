import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BudgetsService } from './budgets.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { createBudgetSchema, updateBudgetSchema } from './dto/budget.dto.js';
import type { CreateBudgetDto, UpdateBudgetDto } from './dto/budget.dto.js';

@ApiTags('budgets')
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly service: BudgetsService) {}

  @Get() @ApiOperation({ summary: 'List budgets' })
  findAll(@CurrentUser() user: AuthUser) { return this.service.findAll(user.id); }

  @Post() @ApiOperation({ summary: 'Create budget' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createBudgetSchema)) body: CreateBudgetDto) { return this.service.create(user.id, body); }

  @Patch(':id') @ApiOperation({ summary: 'Update budget' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodValidationPipe(updateBudgetSchema)) body: UpdateBudgetDto) { return this.service.update(user.id, id, body); }

  @Delete(':id') @ApiOperation({ summary: 'Delete budget' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.remove(user.id, id); }
}
