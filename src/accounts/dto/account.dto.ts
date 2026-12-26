import { z } from 'zod';

export const createAccountSchema = z.object({
  name: z.string().min(1),
  type: z.enum(['BANK', 'CASH', 'E_WALLET', 'OTHER']).default('BANK'),
  currency: z.string().min(1).default('IDR'),
  openingBalance: z.coerce.number().default(0),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export type CreateAccountDto = z.infer<typeof createAccountSchema>;
export const updateAccountSchema = createAccountSchema.partial();
export type UpdateAccountDto = z.infer<typeof updateAccountSchema>;
