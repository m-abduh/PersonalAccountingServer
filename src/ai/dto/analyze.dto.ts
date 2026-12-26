import { z } from 'zod';

export const aiAnalyzeSchema = z.object({
  context: z.enum(['dashboard', 'accounts', 'transactions', 'budgets', 'assets-liabilities', 'accounting', 'reports']).default('dashboard'),
  locale: z.enum(['en', 'id']).optional(),
});

export type AiAnalyzeDto = z.infer<typeof aiAnalyzeSchema>;
