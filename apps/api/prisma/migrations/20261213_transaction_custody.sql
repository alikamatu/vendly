-- Idempotent migration separating seller-direct cash receipts from platform-held online collections.
ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS custody VARCHAR(24) NOT NULL DEFAULT 'PLATFORM_ESCROW',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS verified_amount NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS verified_currency VARCHAR(3);

CREATE INDEX IF NOT EXISTS transactions_custody_status_idx
  ON transactions (custody, status);

-- Backfill existing cash / cash-on-delivery rows so they never masquerade as platform escrow.
UPDATE transactions
SET
  custody = 'SELLER_DIRECT',
  verified_at = NULL,
  verified_amount = NULL,
  verified_currency = NULL,
  status = CASE
    WHEN status = 'SUCCESS' THEN 'CASH_COLLECTED'
    ELSE status
  END
WHERE provider IN ('CASH', 'CASH_ON_DELIVERY')
   OR reference LIKE 'CASH_%';

-- Backfill existing settled Paystack collections that already carry a real gateway reference.
UPDATE transactions
SET
  custody = 'PLATFORM_ESCROW',
  verified_at = COALESCE(verified_at, reconciled_at, updated_at, created_at),
  verified_amount = COALESCE(verified_amount, amount),
  verified_currency = COALESCE(verified_currency, 'GHS')
WHERE provider = 'PAYSTACK'
  AND status IN ('SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED')
  AND provider_ref IS NOT NULL
  AND provider_ref !~ '^(CASH_|LOCAL_|PENDING_)';
