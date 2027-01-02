import { z } from 'zod';

export const createBudgetSchema = z.object({
  categoryId: z.string().min(1),
  periodUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).default('MONTH'),
  periodValue: z.coerce.number().int().min(1).max(365).default(1),
  amount: z.coerce.number().positive(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).default('ON_TRACK'),
});

export type CreateBudgetDto = z.infer<typeof createBudgetSchema>;
export const updateBudgetSchema = createBudgetSchema.partial();
export type UpdateBudgetDto = z.infer<typeof updateBudgetSchema>;
