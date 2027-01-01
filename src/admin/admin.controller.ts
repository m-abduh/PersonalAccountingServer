import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminService } from './admin.service.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  createCouponSchema, createOrderSchema, createPlanSchema, createPromotionSchema, createSubscriptionSchema,
  updateAdminUserSchema, createAdminNoteSchema, updateCouponSchema, updateOrderSchema, updatePlanSchema,
  updatePromotionSchema, updateSettingsSchema, updateSubscriptionSchema,
} from './dto/admin.dto.js';
import type {
  CreateCouponDto, CreateOrderDto, CreatePlanDto, CreatePromotionDto, CreateSubscriptionDto,
  UpdateAdminUserDto, CreateAdminNoteDto, UpdateCouponDto, UpdateOrderDto, UpdatePlanDto, UpdatePromotionDto, UpdateSettingsDto, UpdateSubscriptionDto,
} from './dto/admin.dto.js';

@ApiTags('admin')
@Controller('admin')
@UseGuards(RolesGuard)
@Roles('ADMIN')
export class AdminController {
  constructor(private readonly service: AdminService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Admin dashboard stats' })
  dashboard() { return this.service.getDashboard(); }

  @Get('plans')
  @ApiOperation({ summary: 'List plans' })
  plans() { return this.service.listPlans(); }
  @Post('plans')
  createPlan(@Body(new ZodValidationPipe(createPlanSchema)) body: CreatePlanDto) { return this.service.createPlan(body); }
  @Post('plans/sync-paddle')
  @ApiOperation({ summary: 'Publish local plans to Paddle and save Paddle IDs' })
  syncPlans() { return this.service.publishAllPlansToPaddle(); }
  @Post('plans/:id/sync-paddle')
  @ApiOperation({ summary: 'Publish one plan to Paddle and save Paddle IDs' })
  syncPlan(@Param('id') id: string) { return this.service.publishPlanToPaddle(id); }
  @Patch('plans/:id')
  updatePlan(@Param('id') id: string, @Body(new ZodValidationPipe(updatePlanSchema)) body: UpdatePlanDto) { return this.service.updatePlan(id, body); }
  @Delete('plans/:id')
  deletePlan(@Param('id') id: string) { return this.service.deletePlan(id); }

  @Get('users')
  listUsers() { return this.service.listUsers(); }
  @Get('users/:id')
  getUser(@Param('id') id: string) { return this.service.getUser(id); }
  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body(new ZodValidationPipe(updateAdminUserSchema)) body: UpdateAdminUserDto, @CurrentUser() user: AuthUser) {
    return this.service.updateUser(id, body, user.id);
  }
  @Post('users/:id/notes')
  addNote(@Param('id') id: string, @Body(new ZodValidationPipe(createAdminNoteSchema)) body: CreateAdminNoteDto, @CurrentUser() user: AuthUser) {
    return this.service.addUserNote(id, body.text, user.id);
  }

  @Get('orders')
  listOrders() { return this.service.listOrders(); }
  @Post('orders')
  createOrder(@Body(new ZodValidationPipe(createOrderSchema)) body: CreateOrderDto) { return this.service.createOrder(body); }
  @Patch('orders/:id')
  updateOrder(@Param('id') id: string, @Body(new ZodValidationPipe(updateOrderSchema)) body: UpdateOrderDto) { return this.service.updateOrder(id, body); }

  @Get('subscriptions')
  listSubscriptions() { return this.service.listSubscriptions(); }
  @Post('subscriptions')
  createSubscription(@Body(new ZodValidationPipe(createSubscriptionSchema)) body: CreateSubscriptionDto) { return this.service.createSubscription(body); }
  @Patch('subscriptions/:id')
  updateSubscription(@Param('id') id: string, @Body(new ZodValidationPipe(updateSubscriptionSchema)) body: UpdateSubscriptionDto) { return this.service.updateSubscription(id, body); }

  @Get('coupons')
  listCoupons() { return this.service.listCoupons(); }
  @Post('coupons')
  createCoupon(@Body(new ZodValidationPipe(createCouponSchema)) body: CreateCouponDto) { return this.service.createCoupon(body); }
  @Patch('coupons/:id')
  updateCoupon(@Param('id') id: string, @Body(new ZodValidationPipe(updateCouponSchema)) body: UpdateCouponDto) { return this.service.updateCoupon(id, body); }
  @Delete('coupons/:id')
  deleteCoupon(@Param('id') id: string) { return this.service.deleteCoupon(id); }

  @Get('promotions')
  listPromotions() { return this.service.listPromotions(); }
  @Post('promotions')
  createPromotion(@Body(new ZodValidationPipe(createPromotionSchema)) body: CreatePromotionDto) { return this.service.createPromotion(body); }
  @Patch('promotions/:id')
  updatePromotion(@Param('id') id: string, @Body(new ZodValidationPipe(updatePromotionSchema)) body: UpdatePromotionDto) { return this.service.updatePromotion(id, body); }
  @Delete('promotions/:id')
  deletePromotion(@Param('id') id: string) { return this.service.deletePromotion(id); }

  @Get('settings')
  getSettings() { return this.service.getSettings(); }
  @Patch('settings')
  updateSettings(@Body(new ZodValidationPipe(updateSettingsSchema)) body: UpdateSettingsDto) { return this.service.updateSettings(body); }
}
