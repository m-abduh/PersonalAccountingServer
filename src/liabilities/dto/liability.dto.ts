import { z } from 'zod';

export const createLiabilitySchema = z.object({
  name: z.string().min(1),
  type: z.enum(['LOAN', 'REVOLVING', 'OTHER']),
  outstanding: z.coerce.number().nonnegative(),
  dueDate: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'PAID']).default('ACTIVE'),
});

export type CreateLiabilityDto = z.infer<typeof createLiabilitySchema>;
export const updateLiabilitySchema = createLiabilitySchema.partial();
export type UpdateLiabilityDto = z.infer<typeof updateLiabilitySchema>;
