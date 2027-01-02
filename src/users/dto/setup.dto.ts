import { z } from 'zod';

const coaType = z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']);
const normalBalance = z.enum(['DEBIT', 'CREDIT']);
const txKind = z.enum(['INCOME', 'EXPENSE', 'TRANSFER']);
const budgetPeriodUnit = z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']);
const accountType = z.enum(['BANK', 'CASH', 'E_WALLET', 'OTHER']);
const liabilityType = z.enum(['LOAN', 'REVOLVING', 'OTHER']);

export const setupSchema = z.object({
  profile: z.object({
    name: z.string().trim().min(1).max(120),
    workspaceName: z.string().trim().min(1).max(120),
    baseCurrency: z.string().trim().min(1).max(10),
    locale: z.enum(['en', 'id']),
    timezone: z.string().trim().min(1).max(80),
  }),
  focus: z.string().trim().min(1).max(60),
  chartAccounts: z.array(z.object({
    code: z.string().trim().min(1).max(20),
    name: z.string().trim().min(1).max(120),
    type: coaType,
    normalBalance,
  })).default([]),
  categories: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    kind: txKind,
  })).default([]), // legacy; ignored (COA is master data)
  budgets: z.array(z.object({
    name: z.string().trim().min(1).max(120).optional(),
    chartAccountCode: z.string().trim().min(1).max(20).optional(),
    chartAccountName: z.string().trim().min(1).max(120).optional(),
    categoryName: z.string().trim().min(1).max(120).optional(), // legacy alias
    amount: z.coerce.number().nonnegative(),
    periodUnit: budgetPeriodUnit.default('MONTH'),
    periodValue: z.coerce.number().int().min(1).max(365).default(1),
  })).default([]),
  accounts: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    type: accountType.default('BANK'),
    currency: z.string().trim().min(1).max(10).optional(),
    openingBalance: z.coerce.number().default(0),
  })).default([]),
  assets: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    category: z.string().trim().min(1).max(120).default('General'),
    currentValue: z.coerce.number().nonnegative().default(0),
    note: z.string().trim().max(500).optional(),
  })).default([]),
  liabilities: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    type: liabilityType.default('OTHER'),
    outstanding: z.coerce.number().nonnegative().default(0),
    dueDate: z.string().trim().optional(),
  })).default([]),
});

export type SetupDto = z.infer<typeof setupSchema>;
