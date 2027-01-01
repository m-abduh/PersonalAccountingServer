import { AdminService } from '../admin/admin.service.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly admin: AdminService) {}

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
}
