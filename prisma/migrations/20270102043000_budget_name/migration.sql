-- Add budget display name; allow multiple budgets per category (category is grouping key)
ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "name" TEXT NOT NULL DEFAULT '';

DROP INDEX IF EXISTS "budgets_user_id_category_id_period_unit_period_value_key";
CREATE INDEX IF NOT EXISTS "budgets_user_id_category_id_idx" ON "budgets"("user_id", "category_id");
