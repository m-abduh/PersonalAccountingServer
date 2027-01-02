-- Custom budget periods
DO $$ BEGIN
  CREATE TYPE "BudgetPeriodUnit" AS ENUM ('DAY', 'WEEK', 'MONTH', 'YEAR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "period_unit" "BudgetPeriodUnit";
ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "period_value" INTEGER;

UPDATE "budgets"
SET "period_unit" = CASE WHEN "period"::text = 'YEARLY' THEN 'YEAR'::"BudgetPeriodUnit" ELSE 'MONTH'::"BudgetPeriodUnit" END,
    "period_value" = 1
WHERE "period_unit" IS NULL;

ALTER TABLE "budgets" ALTER COLUMN "period_unit" SET DEFAULT 'MONTH';
ALTER TABLE "budgets" ALTER COLUMN "period_unit" SET NOT NULL;
ALTER TABLE "budgets" ALTER COLUMN "period_value" SET DEFAULT 1;
ALTER TABLE "budgets" ALTER COLUMN "period_value" SET NOT NULL;

DROP INDEX IF EXISTS "budgets_user_id_category_id_period_key";
ALTER TABLE "budgets" DROP COLUMN IF EXISTS "period";

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BudgetPeriod') THEN
    DROP TYPE "BudgetPeriod";
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "budgets_user_id_category_id_period_unit_period_value_key"
ON "budgets"("user_id", "category_id", "period_unit", "period_value");
