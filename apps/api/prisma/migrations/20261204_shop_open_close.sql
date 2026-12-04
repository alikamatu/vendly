ALTER TABLE "seller_profiles"
  ADD COLUMN IF NOT EXISTS "is_shop_open" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "shop_closed_message" TEXT,
  ADD COLUMN IF NOT EXISTS "shop_reopens_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "shop_closed_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "seller_profiles_shop_reopens_at_idx"
  ON "seller_profiles" ("shop_reopens_at")
  WHERE "is_shop_open" = false AND "shop_reopens_at" IS NOT NULL;
