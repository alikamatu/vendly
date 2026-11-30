ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "slug" TEXT;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "parent_id" UUID;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "size_scheme" TEXT;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "has_dimensions" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS "categories_slug_key" ON "categories" ("slug") WHERE "slug" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "categories_parent_id_idx" ON "categories" ("parent_id");

DO $$
BEGIN
  ALTER TABLE "categories"
    ADD CONSTRAINT "categories_parent_id_fkey"
    FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "attribute_definitions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "category_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "options" JSONB,
  "unit" TEXT,
  "is_required" BOOLEAN NOT NULL DEFAULT false,
  "is_filterable" BOOLEAN NOT NULL DEFAULT false,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "attribute_definitions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "attribute_definitions_category_id_key_key"
  ON "attribute_definitions" ("category_id", "key");
CREATE INDEX IF NOT EXISTS "attribute_definitions_category_id_idx"
  ON "attribute_definitions" ("category_id");

DO $$
BEGIN
  ALTER TABLE "attribute_definitions"
    ADD CONSTRAINT "attribute_definitions_category_id_fkey"
    FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "category_id" UUID;
CREATE INDEX IF NOT EXISTS "products_category_id_idx" ON "products" ("category_id");

DO $$
BEGIN
  ALTER TABLE "products"
    ADD CONSTRAINT "products_category_id_fkey"
    FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "size_label" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "product_variants_product_id_size_label_key"
  ON "product_variants" ("product_id", "size_label")
  WHERE "size_label" IS NOT NULL;

INSERT INTO "product_variants" ("id", "product_id", "attributes", "quantity_available", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), p."id", '{}'::jsonb, GREATEST(p."quantity_available", 0), true, NOW(), NOW()
FROM "products" p
WHERE NOT EXISTS (
  SELECT 1 FROM "product_variants" v WHERE v."product_id" = p."id"
);
