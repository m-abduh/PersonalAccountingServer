import { z } from 'zod';

export const createTransactionSchema = z.object({
  accountId: z.string().min(1),
  toAccountId: z.string().min(1).optional().nullable(),
  chartAccountId: z.string().min(1).optional().nullable(),
  categoryId: z.string().min(1).optional().nullable(), // legacy alias
  type: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']),
  amount: z.coerce.number().positive(),
  date: z.string().min(1),
  description: z.string().min(1),
  note: z.string().optional().nullable(),
  status: z.enum(['POSTED', 'DRAFT']).default('POSTED'),
});

export type CreateTransactionDto = z.infer<typeof createTransactionSchema>;
export const updateTransactionSchema = createTransactionSchema.partial();
export type UpdateTransactionDto = z.infer<typeof updateTransactionSchema>;
