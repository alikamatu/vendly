-- Delivery Confirmation & 3-Day Escrow Inspection Tracking
-- Safe, idempotent, preserves all existing rows.

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "buyer_confirmed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "escrow_hold_until" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "escrow_release_reason" VARCHAR(32),
  ADD COLUMN IF NOT EXISTS "delivery_sms_sent_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "release_reminder_sent_at" TIMESTAMP(3);

-- Anchor existing DELIVERED orders so their 3-day window doesn't reset on future edits
UPDATE "orders"
SET
  "delivered_at" = COALESCE("delivered_at", "updated_at"),
  "escrow_hold_until" = COALESCE("escrow_hold_until", "updated_at" + INTERVAL '3 days')
WHERE UPPER("status") = 'DELIVERED'
  AND ("delivered_at" IS NULL OR "escrow_hold_until" IS NULL);

CREATE INDEX IF NOT EXISTS "orders_status_escrow_hold_until_idx"
  ON "orders" ("status", "escrow_hold_until");
