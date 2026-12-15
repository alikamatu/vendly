-- Idempotent migration adding optional buyer escrow protection toggle and 2% escrow fee tracking.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS escrow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS escrow_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
