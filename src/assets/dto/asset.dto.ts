import { z } from 'zod';

export const createAssetSchema = z.object({
  name: z.string().min(1),
  category: z.string().min(1),
  currentValue: z.coerce.number().nonnegative(),
  note: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'SOLD']).default('ACTIVE'),
});

export type CreateAssetDto = z.infer<typeof createAssetSchema>;
export const updateAssetSchema = createAssetSchema.partial();
export type UpdateAssetDto = z.infer<typeof updateAssetSchema>;
