import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AiService } from './ai.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { aiAnalyzeSchema } from './dto/analyze.dto.js';
import type { AiAnalyzeDto } from './dto/analyze.dto.js';
import { parseTransactionSchema } from './dto/parse-transaction.dto.js';
import type { ParseTransactionDto } from './dto/parse-transaction.dto.js';

@ApiTags('ai')
@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  @ApiOperation({ summary: 'Get AI integration status' })
  status() {
    return { configured: Boolean((process.env.GROQ_API_KEY || '').trim()), provider: 'groq' };
  }

  @Post('analyze')
  @ApiOperation({ summary: 'Get/generate AI financial insight (cached by data fingerprint + locale)' })
  analyze(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(aiAnalyzeSchema)) body: AiAnalyzeDto,
  ) {
    return this.ai.analyze(user.id, body.context || 'dashboard', body.locale);
  }

  @Post('parse-transaction')
  @ApiOperation({ summary: 'Parse natural language/voice text into transaction form fields' })
  parseTransaction(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(parseTransactionSchema)) body: ParseTransactionDto,
  ) {
    return this.ai.parseTransaction(user.id, { text: body.text, type: body.type, localeHint: body.locale });
  }
}
