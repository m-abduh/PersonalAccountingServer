import { AdminService } from '../admin/admin.service.js';
import { BillingService } from './billing.service.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly admin: AdminService, private readonly billing: BillingService) {}

  @Public()
  @Get('plans')
  @ApiOperation({ summary: 'Public active plans' })
  plans() {
    return this.admin.getPublicPlans();
  }

  @Public()
  @Get('promotions')
  @ApiOperation({ summary: 'Active promo campaigns for the landing page' })
  promotions() {
    return this.admin.getActivePromotions();
  }

  @Get('my-orders')
  @ApiOperation({ summary: 'Current user billing orders/history' })
  myOrders(@CurrentUser() user: AuthUser) {
    return this.billing.listMyOrders(user.id);
  }
}
