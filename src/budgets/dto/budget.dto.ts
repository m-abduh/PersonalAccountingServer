import { z } from 'zod';

const base = {
  periodUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).default('MONTH'),
  periodValue: z.coerce.number().int().min(1).max(365).default(1),
  amount: z.coerce.number().positive(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).default('ON_TRACK'),
};

export const createBudgetSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  chartAccountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(), // legacy alias
  categoryName: z.string().trim().min(1).max(120).optional(), // legacy alias -> chart account name
  chartAccountName: z.string().trim().min(1).max(120).optional(),
  ...base,
}).refine((v) => !!(v.chartAccountId || v.categoryId || v.chartAccountName || v.categoryName), {
  message: 'chartAccountId or chartAccountName is required',
  path: ['chartAccountId'],
});

export type CreateBudgetDto = z.infer<typeof createBudgetSchema>;
export const updateBudgetSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  chartAccountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  categoryName: z.string().trim().min(1).max(120).optional(),
  chartAccountName: z.string().trim().min(1).max(120).optional(),
  periodUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).optional(),
  periodValue: z.coerce.number().int().min(1).max(365).optional(),
  amount: z.coerce.number().positive().optional(),
  status: z.enum(['ON_TRACK', 'NEAR_LIMIT', 'AT_LIMIT', 'OVER']).optional(),
});
export type UpdateBudgetDto = z.infer<typeof updateBudgetSchema>;
