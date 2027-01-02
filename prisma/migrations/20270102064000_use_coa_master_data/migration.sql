-- Switch master data from categories to chart_accounts

ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "chart_account_id" TEXT;
ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "chart_account_id" TEXT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='categories') THEN
    -- Create missing chart accounts from categories (best-effort mapping)
    INSERT INTO "chart_accounts" ("id","user_id","code","name","type","normal_balance","is_active","created_at","updated_at")
    SELECT
      'mcoa_' || md5(c.id || c.name || c.kind),
      c.user_id,
      CASE
        WHEN c.kind = 'INCOME' THEN '4' || lpad((ROW_NUMBER() OVER (PARTITION BY c.user_id, c.kind ORDER BY c.created_at, c.id))::text, 3, '0')
        WHEN c.kind = 'EXPENSE' THEN '5' || lpad((ROW_NUMBER() OVER (PARTITION BY c.user_id, c.kind ORDER BY c.created_at, c.id))::text, 3, '0')
        ELSE '1' || lpad((ROW_NUMBER() OVER (PARTITION BY c.user_id, c.kind ORDER BY c.created_at, c.id))::text, 3, '0')
      END,
      c.name,
      CASE WHEN c.kind = 'INCOME' THEN 'INCOME'::"CoaType" WHEN c.kind = 'EXPENSE' THEN 'EXPENSE'::"CoaType" ELSE 'ASSET'::"CoaType" END,
      CASE WHEN c.kind = 'INCOME' THEN 'CREDIT'::"NormalBalance" WHEN c.kind = 'EXPENSE' THEN 'DEBIT'::"NormalBalance" ELSE 'DEBIT'::"NormalBalance" END,
      true,
      NOW(), NOW()
    FROM "categories" c
    WHERE NOT EXISTS (
      SELECT 1 FROM "chart_accounts" ca
      WHERE ca.user_id = c.user_id AND lower(ca.name) = lower(c.name)
        AND ((c.kind='INCOME' AND ca.type='INCOME') OR (c.kind='EXPENSE' AND ca.type='EXPENSE') OR (c.kind='TRANSFER'))
    )
    ON CONFLICT DO NOTHING;

    -- Map transactions
    UPDATE "transactions" t
    SET "chart_account_id" = ca.id
    FROM "categories" c
    JOIN "chart_accounts" ca ON ca.user_id = c.user_id AND lower(ca.name) = lower(c.name)
      AND ((c.kind = 'INCOME' AND ca.type = 'INCOME') OR (c.kind = 'EXPENSE' AND ca.type = 'EXPENSE') OR (c.kind = 'TRANSFER' AND ca.type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')))
    WHERE t.category_id = c.id AND t."chart_account_id" IS NULL;

    -- Map budgets
    UPDATE "budgets" b
    SET "chart_account_id" = ca.id
    FROM "categories" c
    JOIN "chart_accounts" ca ON ca.user_id = c.user_id AND lower(ca.name) = lower(c.name) AND ca.type = 'EXPENSE'
    WHERE b.category_id = c.id AND b."chart_account_id" IS NULL;
  END IF;
END $$;

-- If any budget still unmapped, create a fallback expense COA per user
INSERT INTO "chart_accounts" ("id","user_id","code","name","type","normal_balance","is_active","created_at","updated_at")
SELECT 'mcoa_fallback_' || md5(b.user_id), b.user_id, '5999', 'Uncategorized Expense', 'EXPENSE'::"CoaType", 'DEBIT'::"NormalBalance", true, NOW(), NOW()
FROM "budgets" b
WHERE b."chart_account_id" IS NULL
GROUP BY b.user_id
ON CONFLICT DO NOTHING;

UPDATE "budgets" b
SET "chart_account_id" = ca.id
FROM "chart_accounts" ca
WHERE b."chart_account_id" IS NULL AND ca.user_id = b.user_id AND ca.code = '5999' AND ca.type='EXPENSE';

DROP INDEX IF EXISTS "transactions_user_id_category_id_idx";
ALTER TABLE "transactions" DROP CONSTRAINT IF EXISTS "transactions_category_id_fkey";
ALTER TABLE "transactions" DROP COLUMN IF EXISTS "category_id";
CREATE INDEX IF NOT EXISTS "transactions_user_id_chart_account_id_idx" ON "transactions"("user_id", "chart_account_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_chart_account_id_fkey') THEN
    ALTER TABLE "transactions" ADD CONSTRAINT "transactions_chart_account_id_fkey" FOREIGN KEY ("chart_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DROP INDEX IF EXISTS "budgets_user_id_category_id_idx";
ALTER TABLE "budgets" DROP CONSTRAINT IF EXISTS "budgets_category_id_fkey";
ALTER TABLE "budgets" DROP COLUMN IF EXISTS "category_id";
DELETE FROM "budgets" WHERE "chart_account_id" IS NULL;
ALTER TABLE "budgets" ALTER COLUMN "chart_account_id" SET NOT NULL;
CREATE INDEX IF NOT EXISTS "budgets_user_id_chart_account_id_idx" ON "budgets"("user_id", "chart_account_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'budgets_chart_account_id_fkey') THEN
    ALTER TABLE "budgets" ADD CONSTRAINT "budgets_chart_account_id_fkey" FOREIGN KEY ("chart_account_id") REFERENCES "chart_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DROP TABLE IF EXISTS "categories";
