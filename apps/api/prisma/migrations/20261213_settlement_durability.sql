-- Idempotent migration separating webhook receipt from processing status
-- and adding a transactional outbox bridged into BullMQ + Redis.
ALTER TABLE payment_logs
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'RECEIVED',
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS payment_logs_status_updated_at_idx
  ON payment_logs (status, updated_at);

-- Historical rows created before lifecycle tracking were already handled.
UPDATE payment_logs
SET
  status = 'PROCESSED',
  processed_at = COALESCE(processed_at, created_at),
  updated_at = COALESCE(updated_at, created_at)
WHERE status = 'RECEIVED'
  AND processed_at IS NULL
  AND locked_at IS NULL
  AND last_error IS NULL;

CREATE TABLE IF NOT EXISTS payment_notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type VARCHAR(64) NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  enqueued_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payment_notification_outbox_status_created_at_idx
  ON payment_notification_outbox (status, created_at);
