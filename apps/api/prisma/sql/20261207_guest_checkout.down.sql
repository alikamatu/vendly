-- Down Migration for Guest / Phone-Number Checkout (T1.1)
-- Reverses 20261207_guest_checkout.sql cleanly.

DROP TABLE IF EXISTS "sms_delivery_logs";
DROP TABLE IF EXISTS "otp_challenges";
DROP TABLE IF EXISTS "stock_holds";

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_payment_id_fkey";

DROP INDEX IF EXISTS "orders_payment_id_idx";
DROP INDEX IF EXISTS "orders_guest_token_hash_idx";
DROP INDEX IF EXISTS "orders_contact_phone_e164_idx";
DROP INDEX IF EXISTS "orders_idempotency_key_key";

ALTER TABLE "orders"
  DROP COLUMN IF EXISTS "expires_at",
  DROP COLUMN IF EXISTS "payment_id",
  DROP COLUMN IF EXISTS "idempotency_key",
  DROP COLUMN IF EXISTS "guest_token_hash",
  DROP COLUMN IF EXISTS "wallet_phone_e164",
  DROP COLUMN IF EXISTS "contact_phone_e164";

DROP TABLE IF EXISTS "payments";

DROP INDEX IF EXISTS "users_phone_e164_verified_key";
DROP INDEX IF EXISTS "users_phone_e164_idx";
DROP INDEX IF EXISTS "users_phone_e164_key";
