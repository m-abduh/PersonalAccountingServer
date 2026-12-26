import "dotenv/config";
import { PrismaClient, AccountType, TransactionType, TransactionStatus, BudgetPeriod, BudgetStatus, LiabilityType, LiabilityStatus, AssetStatus } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const email = "imuhammadabduh@gmail.com";
  const user = await prisma.user.upsert({
    where: { email },
    update: { name: "Ibrahim", workspaceName: "Personal" },
    create: {
      email,
      name: "Ibrahim",
      workspaceName: "Personal",
      baseCurrency: "IDR",
      timezone: "Asia/Jakarta",
      fiscalYearStart: "January",
      dateFormat: "DD/MM/YYYY",
      numberFormat: "1.234,56",
      locale: "en",
    },
  });

  await prisma.transaction.deleteMany({ where: { userId: user.id } });
  await prisma.budget.deleteMany({ where: { userId: user.id } });
  await prisma.asset.deleteMany({ where: { userId: user.id } });
  await prisma.liability.deleteMany({ where: { userId: user.id } });
  await prisma.category.deleteMany({ where: { userId: user.id } });
  await prisma.account.deleteMany({ where: { userId: user.id } });

  const accounts = await Promise.all([
    prisma.account.create({ data: { userId: user.id, name: "BCA", type: AccountType.BANK, currency: "IDR", openingBalance: 10000000, status: "ACTIVE" } }),
    prisma.account.create({ data: { userId: user.id, name: "Mandiri", type: AccountType.BANK, currency: "IDR", openingBalance: 4000000, status: "ACTIVE" } }),
    prisma.account.create({ data: { userId: user.id, name: "Cash", type: AccountType.CASH, currency: "IDR", openingBalance: 1500000, status: "ACTIVE" } }),
    prisma.account.create({ data: { userId: user.id, name: "GoPay", type: AccountType.E_WALLET, currency: "IDR", openingBalance: 500000, status: "ACTIVE" } }),
  ]);
  const acc = Object.fromEntries(accounts.map((a) => [a.name, a.id]));

  const catDefs: { name: string; kind: TransactionType }[] = [
    { name: "Salary", kind: TransactionType.INCOME },
    { name: "Freelance", kind: TransactionType.INCOME },
    { name: "Food", kind: TransactionType.EXPENSE },
    { name: "Transport", kind: TransactionType.EXPENSE },
    { name: "Housing", kind: TransactionType.EXPENSE },
    { name: "Utilities", kind: TransactionType.EXPENSE },
    { name: "Entertainment", kind: TransactionType.EXPENSE },
    { name: "Health", kind: TransactionType.EXPENSE },
    { name: "Shopping", kind: TransactionType.EXPENSE },
    { name: "Loan Repayment", kind: TransactionType.EXPENSE },
    { name: "Other", kind: TransactionType.EXPENSE },
    { name: "Transfer", kind: TransactionType.TRANSFER },
  ];
  const cats: Record<string, string> = {};
  for (const c of catDefs) {
    const row = await prisma.category.create({ data: { userId: user.id, name: c.name, kind: c.kind, isSystem: true } });
    cats[c.name] = row.id;
  }

  const txs = [
    { ref: "TRX-0001", date: "2026-12-21", description: "Salary - December", category: "Salary", account: "BCA", type: TransactionType.INCOME, amount: 8000000 },
    { ref: "TRX-0002", date: "2026-12-20", description: "Groceries - supermarket", category: "Food", account: "BCA", type: TransactionType.EXPENSE, amount: -500000 },
    { ref: "TRX-0003", date: "2026-12-19", description: "Electricity bill", category: "Utilities", account: "Mandiri", type: TransactionType.EXPENSE, amount: -300000 },
    { ref: "TRX-0004", date: "2026-12-18", description: "Transfer to savings", category: "Transfer", account: "BCA", toAccount: "Mandiri", type: TransactionType.TRANSFER, amount: -1000000 },
    { ref: "TRX-0005", date: "2026-12-17", description: "Coffee shop", category: "Food", account: "Cash", type: TransactionType.EXPENSE, amount: -65000 },
    { ref: "TRX-0006", date: "2026-12-16", description: "Internet bill", category: "Utilities", account: "BCA", type: TransactionType.EXPENSE, amount: -350000 },
    { ref: "TRX-0007", date: "2026-12-15", description: "Ride hailing", category: "Transport", account: "GoPay", type: TransactionType.EXPENSE, amount: -45000 },
    { ref: "TRX-0008", date: "2026-12-14", description: "Freelance project", category: "Freelance", account: "BCA", type: TransactionType.INCOME, amount: 2500000 },
    { ref: "TRX-0009", date: "2026-12-12", description: "Lunch", category: "Food", account: "Cash", type: TransactionType.EXPENSE, amount: -55000 },
    { ref: "TRX-0010", date: "2026-12-10", description: "Movie & snacks", category: "Entertainment", account: "BCA", type: TransactionType.EXPENSE, amount: -150000 },
    { ref: "TRX-0011", date: "2026-12-25", description: "Personal loan installment", category: "Loan Repayment", account: "BCA", type: TransactionType.EXPENSE, amount: -1500000 },
  ];
  for (const t of txs) {
    await prisma.transaction.create({
      data: {
        userId: user.id,
        ref: t.ref,
        date: new Date(t.date),
        description: t.description,
        type: t.type,
        amount: t.amount,
        status: TransactionStatus.POSTED,
        accountId: acc[t.account],
        toAccountId: t.toAccount ? acc[t.toAccount] : null,
        categoryId: cats[t.category],
      },
    });
  }

  await prisma.asset.createMany({
    data: [
      { userId: user.id, name: "Property", category: "Fixed Asset", currentValue: 60000000, note: "Primary residence (estimated)", status: AssetStatus.ACTIVE },
      { userId: user.id, name: "Vehicle", category: "Fixed Asset", currentValue: 15000000, note: "Motorcycle", status: AssetStatus.ACTIVE },
    ],
  });

  await prisma.liability.createMany({
    data: [
      { userId: user.id, name: "Personal Loan", type: LiabilityType.LOAN, outstanding: 10000000, dueDate: new Date("2027-08-15"), status: LiabilityStatus.ACTIVE },
      { userId: user.id, name: "Credit Card", type: LiabilityType.REVOLVING, outstanding: 4500000, dueDate: new Date("2027-01-02"), status: LiabilityStatus.ACTIVE },
    ],
  });

  const budgets = [
    { category: "Food", amount: 1500000, status: BudgetStatus.ON_TRACK },
    { category: "Transport", amount: 1000000, status: BudgetStatus.ON_TRACK },
    { category: "Housing", amount: 1500000, status: BudgetStatus.ON_TRACK },
    { category: "Entertainment", amount: 500000, status: BudgetStatus.AT_LIMIT },
    { category: "Utilities", amount: 900000, status: BudgetStatus.NEAR_LIMIT },
  ];
  for (const b of budgets) {
    await prisma.budget.create({
      data: { userId: user.id, categoryId: cats[b.category], period: BudgetPeriod.MONTHLY, amount: b.amount, status: b.status },
    });
  }

  console.log("Seeded user:", user.email);
  console.log("Accounts:", accounts.length, "Categories:", catDefs.length, "Transactions:", txs.length, "Assets: 2 Liabilities: 2 Budgets:", budgets.length);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(async () => { await prisma.$disconnect(); });
