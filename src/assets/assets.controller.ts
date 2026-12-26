import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssetsService } from './assets.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { createAssetSchema, updateAssetSchema } from './dto/asset.dto.js';
import type { CreateAssetDto, UpdateAssetDto } from './dto/asset.dto.js';

@ApiTags('assets')
@Controller('assets')
export class AssetsController {
  constructor(private readonly service: AssetsService) {}
  @Get() @ApiOperation({ summary: 'List assets' }) findAll(@CurrentUser() user: AuthUser) { return this.service.findAll(user.id); }
  @Post() @ApiOperation({ summary: 'Create asset' }) create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createAssetSchema)) body: CreateAssetDto) { return this.service.create(user.id, body); }
  @Patch(':id') @ApiOperation({ summary: 'Update asset' }) update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodValidationPipe(updateAssetSchema)) body: UpdateAssetDto) { return this.service.update(user.id, id, body); }
  @Delete(':id') @ApiOperation({ summary: 'Delete asset' }) remove(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.remove(user.id, id); }
}
