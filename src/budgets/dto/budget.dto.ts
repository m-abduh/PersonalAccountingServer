import { z } from 'zod';

const base = {
  periodUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).default('MONTH'),
  periodValue: z.coerce.number().int().min(1).max(365).default(1),
  amount: z.coerce.number().positive(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).default('ON_TRACK'),
};

export const createBudgetSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  categoryId: z.string().min(1).optional(),
  categoryName: z.string().trim().min(1).max(120).optional(),
  ...base,
}).refine((v) => !!v.categoryId || !!v.categoryName, { message: 'categoryId or categoryName is required', path: ['categoryName'] });

export type CreateBudgetDto = z.infer<typeof createBudgetSchema>;
export const updateBudgetSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  categoryId: z.string().min(1).optional(),
  categoryName: z.string().trim().min(1).max(120).optional(),
  periodUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).optional(),
  periodValue: z.coerce.number().int().min(1).max(365).optional(),
  amount: z.coerce.number().positive().optional(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).optional(),
});
export type UpdateBudgetDto = z.infer<typeof updateBudgetSchema>;
