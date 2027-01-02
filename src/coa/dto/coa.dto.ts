import { z } from 'zod';

export const createCoaSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(120),
  type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']),
  normalBalance: z.enum(['DEBIT', 'CREDIT']),
  isActive: z.boolean().default(true),
  accountKind: z.enum(['BANK', 'CASH', 'E_WALLET', 'OTHER']).optional().nullable(),
  currency: z.string().min(1).max(10).optional().default('IDR'),
  openingBalance: z.coerce.number().optional().default(0),
  isPaymentAccount: z.boolean().optional().default(false),
});

export type CreateCoaDto = z.infer<typeof createCoaSchema>;
export const updateCoaSchema = createCoaSchema.partial();
export type UpdateCoaDto = z.infer<typeof updateCoaSchema>;
