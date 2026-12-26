import { z } from 'zod';

export const parseTransactionSchema = z.object({
  text: z.string().min(1).max(500),
  type: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']),
  locale: z.enum(['en', 'id']).optional(),
});

export type ParseTransactionDto = z.infer<typeof parseTransactionSchema>;
