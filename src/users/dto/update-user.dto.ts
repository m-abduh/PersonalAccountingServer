import { z } from 'zod';

export const updateUserSchema = z.object({
  name: z.string().min(1).optional(),
  workspaceName: z.string().min(1).optional(),
  baseCurrency: z.string().min(1).optional(),
  timezone: z.string().min(1).optional(),
  fiscalYearStart: z.string().min(1).optional(),
  dateFormat: z.string().min(1).optional(),
  numberFormat: z.string().min(1).optional(),
  locale: z.enum(['en', 'id']).optional(),
});

export type UpdateUserDto = z.infer<typeof updateUserSchema>;
