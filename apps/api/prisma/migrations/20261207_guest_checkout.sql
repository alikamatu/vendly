-- Guest / Phone-Number Checkout Migration (T1.1)
-- Safe, idempotent, preserves all existing rows.

-- 1. Users: allow phone-only accounts (nullable email) and enforce uniqueness on verified phones
-- Legacy email/password rows may share unverified phone_e164 values, so we index all phone_e164
-- rows non-uniquely and enforce uniqueness only where phone_verified_at IS NOT NULL.
ALTER TABLE "users"
  ALTER COLUMN "email" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "users_phone_e164_idx"
  ON "users" ("phone_e164");

DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_e164_verified_key"
    ON "users" ("phone_e164")
    WHERE "phone_e164" IS NOT NULL AND "phone_verified_at" IS NOT NULL;
EXCEPTION
  WHEN unique_violation THEN
    RAISE NOTICE 'Skipped users_phone_e164_verified_key due to existing duplicate verified phone_e164 rows';
END $$;

-- 2. Payments table for direct Mobile Money charges & state machine
CREATE TABLE IF NOT EXISTS "payments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reference" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
  "provider_ref" TEXT,
  "network" VARCHAR(10) NOT NULL,
  "amount" DECIMAL(10, 2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'GHS',
  "wallet_phone_e164" TEXT NOT NULL,
  "contact_phone_e164" TEXT NOT NULL,
  "customer_email" TEXT,
  "state" VARCHAR(32) NOT NULL DEFAULT 'created',
  "failure_code" TEXT,
  "display_text" TEXT,
  "payment_token_hash" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "otp_attempts" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "paid_at" TIMESTAMP(3),
  "refund_ref" TEXT,
  "metadata" JSONB DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payments_network_check" CHECK ("network" IN ('mtn', 'vod', 'atl')),
  CONSTRAINT "payments_state_check" CHECK ("state" IN ('created', 'awaiting_approval', 'awaiting_otp', 'paid', 'failed', 'expired', 'cancelled'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "payments_reference_key" ON "payments" ("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "payments_provider_ref_key" ON "payments" ("provider_ref");
CREATE UNIQUE INDEX IF NOT EXISTS "payments_idempotency_key_key" ON "payments" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "payments_provider_ref_idx" ON "payments" ("provider_ref");
CREATE INDEX IF NOT EXISTS "payments_state_expires_at_idx" ON "payments" ("state", "expires_at");
CREATE INDEX IF NOT EXISTS "payments_wallet_phone_state_created_idx" ON "payments" ("wallet_phone_e164", "state", "created_at");
CREATE INDEX IF NOT EXISTS "payments_payment_token_hash_idx" ON "payments" ("payment_token_hash");

-- 3. Orders: nullable buyer_id, guest contact/wallet phones, tracking token hash, idempotency key, payment link
ALTER TABLE "orders"
  ALTER COLUMN "buyer_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "contact_phone_e164" TEXT,
  ADD COLUMN IF NOT EXISTS "wallet_phone_e164" TEXT,
  ADD COLUMN IF NOT EXISTS "guest_token_hash" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "payment_id" UUID,
  ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_key" ON "orders" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "orders_contact_phone_e164_idx" ON "orders" ("contact_phone_e164");
CREATE INDEX IF NOT EXISTS "orders_guest_token_hash_idx" ON "orders" ("guest_token_hash");
CREATE INDEX IF NOT EXISTS "orders_payment_id_idx" ON "orders" ("payment_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_id_fkey'
  ) THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_payment_id_fkey"
      FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Return requests: allow guest return/dispute filing (nullable buyer_id)
ALTER TABLE "return_requests"
  ALTER COLUMN "buyer_id" DROP NOT NULL;

-- 5. Stock holds: 15-minute checkout inventory reservations
CREATE TABLE IF NOT EXISTS "stock_holds" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "quantity" INTEGER NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'HELD',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_holds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_holds_status_check" CHECK ("status" IN ('HELD', 'CONVERTED', 'RELEASED')),
  CONSTRAINT "stock_holds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "stock_holds_order_id_idx" ON "stock_holds" ("order_id");
CREATE INDEX IF NOT EXISTS "stock_holds_status_expires_at_idx" ON "stock_holds" ("status", "expires_at");
CREATE INDEX IF NOT EXISTS "stock_holds_product_variant_status_idx" ON "stock_holds" ("product_id", "variant_id", "status");

-- 6. OTP challenges: claim, login, lookup, escrow_action
CREATE TABLE IF NOT EXISTS "otp_challenges" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "phone_e164" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "purpose" VARCHAR(32) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "ip" VARCHAR(64),
  "device_id" VARCHAR(128),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "otp_challenges_purpose_check" CHECK ("purpose" IN ('claim', 'login', 'lookup', 'escrow_action'))
);

CREATE INDEX IF NOT EXISTS "otp_challenges_phone_purpose_created_idx"
  ON "otp_challenges" ("phone_e164", "purpose", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "otp_challenges_expires_at_idx"
  ON "otp_challenges" ("expires_at");

-- 7. SMS delivery logs (masked phone, no PII / OTP body stored)
CREATE TABLE IF NOT EXISTS "sms_delivery_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" VARCHAR(32) NOT NULL,
  "recipient_masked" VARCHAR(32) NOT NULL,
  "correlation_id" VARCHAR(128),
  "status" VARCHAR(16) NOT NULL,
  "provider_message_id" TEXT,
  "error_code" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sms_delivery_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sms_delivery_logs_correlation_id_idx" ON "sms_delivery_logs" ("correlation_id");
CREATE INDEX IF NOT EXISTS "sms_delivery_logs_created_at_idx" ON "sms_delivery_logs" ("created_at" DESC);
