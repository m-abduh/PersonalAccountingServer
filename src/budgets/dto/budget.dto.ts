import { z } from 'zod';

export const createBudgetSchema = z.object({
  categoryId: z.string().min(1),
  period: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  amount: z.coerce.number().positive(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).default('ON_TRACK'),
});

export type CreateBudgetDto = z.infer<typeof createBudgetSchema>;
export const updateBudgetSchema = createBudgetSchema.partial();
export type UpdateBudgetDto = z.infer<typeof updateBudgetSchema>;
