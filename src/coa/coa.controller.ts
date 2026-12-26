import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CoaService } from './coa.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { createCoaSchema, updateCoaSchema } from './dto/coa.dto.js';
import type { CreateCoaDto, UpdateCoaDto } from './dto/coa.dto.js';

@ApiTags('coa')
@Controller('coa')
export class CoaController {
  constructor(private readonly service: CoaService) {}

  @Get()
  @ApiOperation({ summary: 'List chart of accounts' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.service.findAll(user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Create COA account' })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createCoaSchema)) body: CreateCoaDto,
  ) {
    return this.service.create(user.id, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update COA account' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCoaSchema)) body: UpdateCoaDto,
  ) {
    return this.service.update(user.id, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete COA account' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user.id, id);
  }
}
