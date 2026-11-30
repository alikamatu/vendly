ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "seller_id" UUID;

CREATE INDEX IF NOT EXISTS "order_items_seller_id_idx" ON "order_items" ("seller_id");

DO $$
BEGIN
  ALTER TABLE "order_items"
    ADD CONSTRAINT "order_items_seller_id_fkey"
    FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE SET NULL;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

UPDATE "order_items" AS oi
SET "seller_id" = p."seller_id"
FROM "products" AS p
WHERE oi."product_id" = p."id"
  AND oi."seller_id" IS NULL;
