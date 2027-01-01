import { Body, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator.js';
import { BillingService } from './billing.service.js';

@ApiTags('billing')
@Controller('billing')
export class BillingWebhookController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Post('webhook/paddle')
  @HttpCode(200)
  @ApiOperation({ summary: 'Paddle webhook receiver' })
  async paddle(@Req() req: Request, @Headers('paddle-signature') signature?: string) {
    const raw = (req as any).rawBody as Buffer | undefined;
    const rawBody = raw ? raw.toString('utf8') : JSON.stringify(req.body ?? {});
    this.billing.verifySignature(rawBody, signature);
    const event = raw ? JSON.parse(rawBody) : req.body;
    return this.billing.handleEvent(event);
  }
}
