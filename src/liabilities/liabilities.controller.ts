import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LiabilitiesService } from './liabilities.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { createLiabilitySchema, updateLiabilitySchema } from './dto/liability.dto.js';
import type { CreateLiabilityDto, UpdateLiabilityDto } from './dto/liability.dto.js';

@ApiTags('liabilities')
@Controller('liabilities')
export class LiabilitiesController {
  constructor(private readonly service: LiabilitiesService) {}
  @Get() @ApiOperation({ summary: 'List liabilities' }) findAll(@CurrentUser() user: AuthUser) { return this.service.findAll(user.id); }
  @Post() @ApiOperation({ summary: 'Create liability' }) create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createLiabilitySchema)) body: CreateLiabilityDto) { return this.service.create(user.id, body); }
  @Patch(':id') @ApiOperation({ summary: 'Update liability' }) update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodValidationPipe(updateLiabilitySchema)) body: UpdateLiabilityDto) { return this.service.update(user.id, id, body); }
  @Delete(':id') @ApiOperation({ summary: 'Delete liability' }) remove(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.remove(user.id, id); }
}
