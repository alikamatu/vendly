-- Idempotent migration for refund reconciliation, idempotency, and provider tracking.
ALTER TABLE refunds
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS provider_status TEXT,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS refunds_idempotency_key_key
  ON refunds (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS refunds_provider_ref_idx
  ON refunds (provider_ref)
  WHERE provider_ref IS NOT NULL;
