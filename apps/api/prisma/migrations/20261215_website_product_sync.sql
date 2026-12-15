-- Website Product Sync tracking fields for products and seller_profiles.
-- Safe, additive, idempotent migration.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS source_platform VARCHAR(32),
  ADD COLUMN IF NOT EXISTS source_external_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_sync_status VARCHAR(32),
  ADD COLUMN IF NOT EXISTS last_sync_error TEXT;

CREATE INDEX IF NOT EXISTS products_seller_source_url_idx
  ON products (seller_id, source_url)
  WHERE source_url IS NOT NULL;

ALTER TABLE seller_profiles
  ADD COLUMN IF NOT EXISTS source_website_url TEXT,
  ADD COLUMN IF NOT EXISTS last_website_sync_at TIMESTAMPTZ;
