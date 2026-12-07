# Verndly Guest / Phone-Number Checkout — Progress Log

## Dependencies Added

_(None yet. Every new dependency must be justified here.)_

## BLOCKERS

_(None yet.)_

---

## Task Log

### T0.1 — Map the current checkout

**Goal & Acceptance Criteria:** Locate the cart, checkout page, auth guard, order and payment modules, existing Paystack integration, escrow module, and SMS provider (if any). Produce `docs/guest-checkout/RECON.md` with exact file paths, current order/payment/user/escrow schema, sign-in wall enforcement points, escrow creation/release flow, and existing webhook endpoint(s), sufficient for another engineer to implement without re-reading the codebase. No code changes.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `docs/guest-checkout/RECON.md`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Confirmed Prisma 7 + raw SQL migrations in `apps/api/prisma/migrations/*.sql`.
  - Confirmed Arkesel (`apps/api/src/auth/arkesel.client.ts`) is the existing primary Ghana SMS provider.
  - Confirmed Paystack webhook (`POST /webhooks/paystack`) already validates HMAC-SHA512 over `req.rawBody` and dedupes via `payment_logs.event_id`, but needs amount/currency verification and guest payment state integration in T3.1.
  - Confirmed escrow (`settlePaidOrder` + `releaseEscrowForOrder`) does not branch on `buyer_id`; per-seller sub-orders linked to a single parent payment will reuse the exact same escrow/payout pipeline.
- **Tests Added:** N/A (recon-only task; verified existing 20 API suites / 148 tests pass).
- **Deferred:** None.
