import { z } from 'zod';

const planBase = z.object({
  name: z.string().min(1),
  slug: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  price: z.coerce.number().min(0),
  currency: z.string().default('USD'),
  durationDays: z.coerce.number().int().min(1),
  durationLabel: z.string().min(1),
  features: z.array(z.string().min(1)).default([]),
  active: z.boolean().default(true),
  popular: z.boolean().default(false),
  badge: z.string().optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  paddleProductId: z.string().optional().nullable(),
  paddlePriceId: z.string().optional().nullable(),
});

export const createPlanSchema = planBase;
export const updatePlanSchema = planBase.partial();
export type CreatePlanDto = z.infer<typeof createPlanSchema>;
export type UpdatePlanDto = z.infer<typeof updatePlanSchema>;

export const createCouponSchema = z.object({
  code: z.string().min(1),
  type: z.enum(['PERCENT', 'FIXED']),
  value: z.coerce.number().min(0),
  uses: z.coerce.number().int().min(0).default(0),
  maxUses: z.coerce.number().int().min(1).default(100),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  expiresAt: z.string().optional().nullable(),
});
export const updateCouponSchema = createCouponSchema.partial();
export type CreateCouponDto = z.infer<typeof createCouponSchema>;
export type UpdateCouponDto = z.infer<typeof updateCouponSchema>;

export const createPromotionSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  discount: z.string().min(1),
  status: z.enum(['ACTIVE', 'SCHEDULED', 'ENDED']).default('SCHEDULED'),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
});
export const updatePromotionSchema = createPromotionSchema.partial();
export type CreatePromotionDto = z.infer<typeof createPromotionSchema>;
export type UpdatePromotionDto = z.infer<typeof updatePromotionSchema>;

export const updateAdminUserSchema = z.object({
  name: z.string().min(1).optional(),
  role: z.enum(['USER', 'ADMIN']).optional(),
  planId: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});
export type UpdateAdminUserDto = z.infer<typeof updateAdminUserSchema>;

export const createAdminNoteSchema = z.object({
  text: z.string().min(1),
});
export type CreateAdminNoteDto = z.infer<typeof createAdminNoteSchema>;

export const updateSettingsSchema = z.object({
  maintenance: z.boolean().optional(),
});
export type UpdateSettingsDto = z.infer<typeof updateSettingsSchema>;

export const createSubscriptionSchema = z.object({
  userId: z.string().min(1),
  planId: z.string().min(1),
  status: z.enum(['ACTIVE', 'INACTIVE', 'PAST_DUE', 'CANCELED', 'TRIALING']).default('ACTIVE'),
  startDate: z.string().min(1),
  endDate: z.string().optional().nullable(),
  autoRenew: z.boolean().default(false),
});
export const updateSubscriptionSchema = createSubscriptionSchema.partial();
export type CreateSubscriptionDto = z.infer<typeof createSubscriptionSchema>;
export type UpdateSubscriptionDto = z.infer<typeof updateSubscriptionSchema>;

export const createOrderSchema = z.object({
  userId: z.string().optional().nullable(),
  planId: z.string().optional().nullable(),
  customerName: z.string().min(1),
  customerEmail: z.string().email(),
  amount: z.coerce.number().min(0),
  currency: z.string().default('USD'),
  status: z.enum(['PENDING', 'PAID', 'FAILED', 'REFUNDED']).default('PENDING'),
  provider: z.enum(['PADDLE', 'MANUAL']).default('MANUAL'),
});
export const updateOrderSchema = z.object({
  status: z.enum(['PENDING', 'PAID', 'FAILED', 'REFUNDED']).optional(),
});
export type CreateOrderDto = z.infer<typeof createOrderSchema>;
export type UpdateOrderDto = z.infer<typeof updateOrderSchema>;
