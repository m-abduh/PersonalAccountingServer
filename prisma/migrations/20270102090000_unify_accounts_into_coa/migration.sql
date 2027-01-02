-- Unify accounts into chart_accounts (COA master data)
ALTER TABLE "chart_accounts" ADD COLUMN IF NOT EXISTS "account_kind" "AccountType";
ALTER TABLE "chart_accounts" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'IDR';
ALTER TABLE "chart_accounts" ADD COLUMN IF NOT EXISTS "opening_balance" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "chart_accounts" ADD COLUMN IF NOT EXISTS "is_payment_account" BOOLEAN NOT NULL DEFAULT false;

DO $$
DECLARE r RECORD; v_code TEXT; n INT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='accounts') THEN
    FOR r IN SELECT * FROM "accounts" ORDER BY created_at, id LOOP
      -- pick free ASSET code
      n := 1101;
      LOOP
        v_code := lpad(n::text, 4, '0');
        EXIT WHEN NOT EXISTS (SELECT 1 FROM "chart_accounts" ca WHERE ca.user_id = r.user_id AND ca.code = v_code);
        n := n + 1;
        IF n > 1999 THEN v_code := 'A' || substr(md5(r.id),1,4); EXIT; END IF;
      END LOOP;

      INSERT INTO "chart_accounts" ("id","user_id","code","name","type","normal_balance","is_active","account_kind","currency","opening_balance","is_payment_account","created_at","updated_at")
      VALUES (r.id, r.user_id, v_code, r.name, 'ASSET'::"CoaType", 'DEBIT'::"NormalBalance", (r.status = 'ACTIVE'), r.type, COALESCE(r.currency,'IDR'), COALESCE(r.opening_balance,0), true, r.created_at, r.updated_at)
      ON CONFLICT ("id") DO UPDATE SET
        "account_kind" = EXCLUDED."account_kind",
        "currency" = EXCLUDED."currency",
        "opening_balance" = EXCLUDED."opening_balance",
        "is_payment_account" = true,
        "is_active" = EXCLUDED."is_active",
        "name" = EXCLUDED."name";
    END LOOP;
  END IF;
END $$;

-- ensure transaction FKs now point to chart_accounts
ALTER TABLE "transactions" DROP CONSTRAINT IF EXISTS "transactions_account_id_fkey";
ALTER TABLE "transactions" DROP CONSTRAINT IF EXISTS "transactions_to_account_id_fkey";
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_account_id_fkey') THEN
    ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_to_account_id_fkey') THEN
    ALTER TABLE "transactions" ADD CONSTRAINT "transactions_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DROP TABLE IF EXISTS "accounts";
