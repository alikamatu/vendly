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

### T0.2 — Add the feature flag

**Goal & Acceptance Criteria:** Add `GUEST_CHECKOUT_ENABLED` readable by both API and web, defaulting to `false` (off). When off, application behavior is identical to today and every guest route rejects requests via a reusable guard. Also preserve structured error `code` in `AllExceptionsFilter` so all new endpoints emit stable error codes alongside human messages.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/common/feature-flags/feature-flags.service.ts`, `apps/api/src/common/feature-flags/guest-checkout-enabled.guard.ts`, `apps/api/src/common/feature-flags/feature-flags.module.ts`, `apps/api/src/common/feature-flags/feature-flags.spec.ts`, `apps/api/src/common/filters/http-exception.filter.ts`, `apps/api/src/app.module.ts`, `apps/api/.env.example`, `apps/web/lib/feature-flags.ts`, `apps/web/lib/feature-flags.test.mjs`, `apps/web/.env.example`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added global `FeatureFlagsModule` with `FeatureFlagsService` and `GuestCheckoutEnabledGuard` (returns `404` with `{ code: 'GUEST_CHECKOUT_DISABLED', message: ... }` when disabled).
  - Updated `AllExceptionsFilter` to preserve structured `code` from `HttpException` responses.
  - Added web flag helper `isGuestCheckoutEnabled()` reading `NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED` with server fallback `GUEST_CHECKOUT_ENABLED`, strictly default off.
- **Tests Added:** `feature-flags.spec.ts` (5 tests) and `apps/web/lib/feature-flags.test.mjs` (1 test). API & Web `type-check` passed.
- **Deferred:** None.

### T1.1 — Migrations

**Goal & Acceptance Criteria:** Extend `users`, `orders`, and `return_requests`, and add `payments`, `stock_holds`, and `otp_challenges` tables plus required unique constraints and indexes (`contact_phone_e164`, `provider_ref`, `guest_token_hash`, `idempotency_key`, etc.) matching Verndly's Prisma + raw SQL migration conventions (`apps/api/prisma/migrations/*.sql` + paired down-migration in `apps/api/prisma/sql/`). Existing rows must remain completely unaffected and `prisma generate` + `tsc --noEmit` must pass cleanly.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/prisma/migrations/20261207_guest_checkout.sql`, `apps/api/prisma/sql/20261207_guest_checkout.down.sql`, `apps/api/prisma/schema.prisma`, `apps/api/src/prisma/guest-checkout-migration.spec.ts`, plus null-safety updates in 11 existing API services (`order-events.service.ts`, `analytics.service.ts`, `account-lifecycle.service.ts`, `admin.service.ts`, `auth.service.ts`, `oauth.service.ts`, `admin-sms.service.ts`, `order.service.ts`, `payments.service.ts`, `product.service.ts`, `store.service.ts`).
- **Decisions Made:**
  - Followed Verndly's `PrismaService.applyPendingSql()` convention (`prisma/migrations/*.sql` auto-applied on boot) and placed the reversible down-migration in `prisma/sql/20261207_guest_checkout.down.sql` so it is never auto-executed at startup.
  - Added `payments`, `stock_holds`, `otp_challenges`, and `sms_delivery_logs` tables, made `users.email`, `orders.buyer_id`, and `return_requests.buyer_id` nullable, added `users_phone_e164_key` unique index, and added all required guest checkout columns and indexes.
  - Note: Local PostgreSQL (`psql`) is not installed in this environment; verified via `prisma validate`, `prisma generate`, SQL idempotency/completeness spec, and full `tsc --noEmit`. Run against staging DB copy before enabling flag in production.
- **Tests Added:** `guest-checkout-migration.spec.ts` (2 tests), plus verified `order.service.spec.ts` & `payments-admin.spec.ts` (21 total passing).
- **Deferred:** Live up/down execution on a staging PostgreSQL snapshot (no local `psql` binary in this workspace).

### T1.2 — Phone utility

**Goal & Acceptance Criteria:** Implement a shared Ghana phone utility (`normalizeGhPhone()`, `detectNetworkDefault()`, `toLocalGhPhone()`, `maskGhPhone()`) in `@vendly/gh-phone` shared by both `@vendly/api` and `@vendly/web`. Must accept `024xxxxxxx`, `24xxxxxxx`, `+23324xxxxxxx`, `23324xxxxxxx` (including spaces, dashes, and parentheses), return canonical E.164 (`+233...`) or a typed error, and map every prefix for MTN (`mtn`), Telecel (`vod`), and AirtelTigo (`atl`) as a default only. Covered by unit tests on both API and web.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `packages/gh-phone/package.json`, `packages/gh-phone/index.cjs`, `packages/gh-phone/index.mjs`, `packages/gh-phone/index.d.ts`, `apps/api/src/common/gh-phone.ts`, `apps/api/src/common/gh-phone.spec.ts`, `apps/web/lib/utils/gh-phone.ts`, `apps/web/lib/utils/gh-phone.test.mjs`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Created zero-dependency shared package `packages/gh-phone` (CommonJS + ESM + TypeScript declarations) consumed by both `apps/api/src/common/gh-phone.ts` and `apps/web/lib/utils/gh-phone.ts`.
  - Covers every MTN (`24, 25, 53, 54, 55, 59`), Telecel (`20, 50`), and AirtelTigo (`26, 27, 56, 57`) prefix as default suggestions only (MNP-safe).
  - Included `maskGhPhone()` (`024****123`) and `toLocalGhPhone()` (`024xxxxxxx`) for Paystack charges and PII-safe logging.
- **Tests Added:** `gh-phone.spec.ts` (41 tests) and `apps/web/lib/utils/gh-phone.test.mjs` (4 tests); API & Web `type-check` passed.
- **Deferred:** None.

### T1.3 — Payment state machine

**Goal & Acceptance Criteria:** Implement a single `PaymentStateMachineService` enforcing valid Mobile Money payment state transitions across `created`, `awaiting_approval`, `awaiting_otp`, `paid`, `failed`, `expired`, `cancelled`. `paid` (and terminal failure states) cannot transition further (refunds do not alter `paid` state). Illegal transitions throw a typed error with stable error code `ILLEGAL_PAYMENT_TRANSITION`. Verify with table-driven tests covering every allowed and forbidden `(from, to)` pair in the full 7×7 matrix.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/payment-state-machine.service.ts`, `apps/api/src/payments/payment-state-machine.service.spec.ts`, `apps/api/src/payments/payments.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Enforced all state transitions in `PaymentStateMachineService` with `IllegalPaymentTransitionError` (`code: 'ILLEGAL_PAYMENT_TRANSITION'`).
  - Kept `paid`, `failed`, `expired`, and `cancelled` strictly terminal; refunds are recorded separately via `refund_ref` / `Refund` without mutating `paid` state.
  - Allowed `created -> failed` (immediate provider decline) and `awaiting_otp -> paid|failed|expired|cancelled` (reconciliation / timeout) while forbidding `created -> paid` and all backwards transitions.
- **Tests Added:** `payment-state-machine.service.spec.ts` (51 tests covering all 49 matrix pairs + terminal/validity checks).
- **Deferred:** None.

### T2.1 — Charge service

**Goal & Acceptance Criteria:** Implement `PaystackChargeService.chargeMobileMoney()` calling Paystack `POST /charge` with `amount` in pesewas, `currency: "GHS"`, `reference`, `email` (or `<digits>@guest.verndly.com` non-routable placeholder), and `mobile_money: { phone, provider }`. Map `pay_offline` → `awaiting_approval` and `send_otp` → `awaiting_otp` (never marking `paid` from initial charge response). Map provider errors to safe internal error codes; provider timeouts return a retryable result without creating a second charge. Cover all statuses and timeout behavior with unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/paystack-charge.service.ts`, `apps/api/src/payments/paystack-error-mapper.ts`, `apps/api/src/payments/paystack-charge.service.spec.ts`, `apps/api/src/payments/payments.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Implemented `PaystackChargeService.chargeMobileMoney()` and `submitOtp()` calling Paystack `/charge` and `/charge/submit_otp` with amount in pesewas, `GHS`, local 10-digit Ghana phone, network (`mtn|vod|atl`), and non-routable `<digits>@guest.verndly.com` placeholder email when omitted.
  - Strictly never marks `paid` from initial `/charge` response; immediate `success` maps to `awaiting_approval` with `shouldVerifyImmediately: true`.
  - Added `paystack-error-mapper.ts` so raw provider errors are never returned to clients; timeouts return retryable `PROVIDER_TIMEOUT` with `nextState: null` (no second charge).
- **Tests Added:** `paystack-charge.service.spec.ts` (6 tests).
- **Deferred:** None.

### T2.2 — OTP submit

**Goal & Acceptance Criteria:** Implement `POST /payments/:id/otp` (guarded by `GUEST_CHECKOUT_ENABLED` and unguessable payment/guest token) calling Paystack `/charge/submit_otp` with the code and payment reference, with per-payment attempt rate limiting (max 5 attempts). Wrong code returns a clear, retryable error (`INVALID_OTP`); success transitions payment state from `awaiting_otp` → `awaiting_approval` via `PaymentStateMachineService`.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/common/opaque-token.util.ts`, `apps/api/src/payments/dto/submit-payment-otp.dto.ts`, `apps/api/src/payments/guest-payments.service.ts`, `apps/api/src/payments/guest-payments.controller.ts`, `apps/api/src/payments/guest-payments.service.spec.ts`, `apps/api/src/payments/payments.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Registered `GuestPaymentsController` after `PaymentsController` and validated `:id` with `ParseUUIDPipe` so existing static `/payments/*` routes are never shadowed.
  - Enforced constant-time SHA-256 token verification (`x-payment-token` / `x-guest-token`) and per-payment max 5 OTP attempts (`429 OTP_RATE_LIMITED`).
- **Tests Added:** `guest-payments.service.spec.ts` (4 tests).
- **Deferred:** None.

### T2.3 — Guest checkout endpoint

**Goal & Acceptance Criteria:** Implement `POST /checkout/guest` (guarded by `GUEST_CHECKOUT_ENABLED` and requiring `Idempotency-Key` header). Validates cart items, store availability, and prices strictly server-side (rejecting client price tampering with `PRICE_MISMATCH`), reserves stock atomically for 15 minutes (`OUT_OF_STOCK` before any charge), creates one `Payment` and internal per-seller `Order` + `Transaction` records for single- or multi-seller carts, and initiates a single Paystack Mobile Money charge. Re-submitting the same `Idempotency-Key` returns the same payment/order without a second charge.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/dto/guest-checkout.dto.ts`, `apps/api/src/payments/stock-holds.service.ts`, `apps/api/src/payments/guest-checkout.service.ts`, `apps/api/src/payments/guest-checkout.controller.ts`, `apps/api/src/payments/guest-checkout.service.spec.ts`, `apps/api/src/payments/payments.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Enforced mandatory `Idempotency-Key` header (min 8 chars) backed by DB unique constraint (`payments.idempotency_key`) plus 10-min cache replay so double-submits never create a second Paystack charge.
  - Grouped cart items by `seller_id` inside one Prisma transaction: single `Payment` + N internal per-seller `Order` & `Transaction` rows + 15-min atomic `StockHold` reservations (`OUT_OF_STOCK` before any charge).
  - Rejected client price tampering via `expectedUnitPrice` / `expectedTotal` checks (`PRICE_MISMATCH`) while always charging authoritative DB totals.
- **Tests Added:** `guest-checkout.service.spec.ts` (6 tests).
- **Deferred:** None.

### T2.3b — Payment status endpoint

**Goal & Acceptance Criteria:** Implement `GET /payments/:id` (flag-guarded, authorized strictly by `x-payment-token`, `x-guest-token`, or `?token=` matching the SHA-256 hash in DB, never by id alone). Returns `state`, `displayText`, `secondsRemaining`, safe mapped `failureCode`/`failureMessage`, masked phones, and order summary (including `canOneTapClaim` when paid and wallet phone equals contact phone). Tests prove another buyer's payment cannot be read by guessing ids.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/guest-payments.service.ts`, `apps/api/src/payments/guest-payments.controller.ts`, `apps/api/src/payments/guest-payments.service.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added `GET /payments/:id` gated by `GuestCheckoutEnabledGuard`, `ParseUUIDPipe`, and constant-time token verification (`x-payment-token`, `x-guest-token`, or `?token=`).
  - Returns `state`, `displayText`, `secondsRemaining`, mapped `failureCode`/`failureMessage`, masked phones (`024****567`), `canOneTapClaim`, and order item summaries.
- **Tests Added:** 3 new tests in `guest-payments.service.spec.ts` (7 total passing).
- **Deferred:** None.

### T3.1 — Webhook handler

**Goal & Acceptance Criteria:** Extend `POST /webhooks/paystack` to verify `x-paystack-signature` (HMAC-SHA512 over raw body), deduplicate events atomically, verify paid `amount` (pesewas) and `currency` (`GHS`) against the `Payment`/`Transaction`, transition guest payments through `PaymentStateMachineService`, convert stock holds to sold without double-deducting inventory, invoke the exact same escrow settlement (`settlePaidOrder`) for every linked order, send a buyer receipt SMS, notify sellers, and release stock holds on `charge.failed`. Tests cover invalid signature, replayed event, amount mismatch, event before client polls, unknown reference, and failure handling.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/payments.repository.ts`, `apps/api/src/payments/payments.service.ts`, `apps/api/src/payments/paystack-webhook.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Extended `POST /webhooks/paystack` (`PaymentsService.handleWebhook`) to verify paid amount (pesewas) and currency (`GHS`) before settling both guest `Payment` and signed-in `Transaction` flows.
  - Updated `PaymentsRepository.finalizeOrderInventory` to detect `StockHold` rows and convert `HELD -> CONVERTED` without double-deducting stock.
  - Guest orders flow through the exact same `settlePaidOrder` escrow/ledger/seller-notification pipeline, plus buyer receipt SMS with masked logging and placeholder-email suppression.
  - `charge.failed` transitions guest payments to `failed` with safe mapped `failure_code`, cancels unpaid orders, and releases stock holds.
- **Tests Added:** `paystack-webhook.spec.ts` (6 tests); verified `payments-admin.spec.ts` (6 tests) still passing.
- **Deferred:** None.

### T3.2 — Reconciliation job

**Goal & Acceptance Criteria:** Implement a per-minute cron job (`PaymentReconciliationService`) checking payments stuck in `awaiting_approval` or `awaiting_otp` past `expires_at` + grace via Paystack `GET /transaction/verify/:reference`, transitioning them to `paid` (recovering lost webhooks through `handleGuestChargeSuccess`), `failed`, or `expired`. Verified with unit tests proving a simulated lost webhook is recovered cleanly.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/payment-reconciliation.service.ts`, `apps/api/src/payments/payment-reconciliation.service.spec.ts`, `apps/api/src/payments/payments.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Runs `@Cron(CronExpression.EVERY_MINUTE)` with re-entrancy lock, checking `awaiting_approval` and `awaiting_otp` payments past `expires_at + 15s` grace against Paystack `GET /transaction/verify/:reference`.
  - Paystack verify has the final word: `success` recovers lost webhooks via `PaymentsService.handleGuestChargeSuccess`, `failed`/`reversed` transitions to `failed`, and `abandoned`/pending/404 past expiry transitions to `expired` and releases stock holds.
- **Tests Added:** `payment-reconciliation.service.spec.ts` (3 tests).
- **Deferred:** None.

### T3.3 — Stock holds

**Goal & Acceptance Criteria:** Complete stock-hold lifecycle by adding a per-minute orphan release cron (`StockHoldsService.sweepOrphanedHolds()`) that sweeps expired `HELD` rows, restores inventory idempotently, and marks abandoned `AWAITING_PAYMENT` orders `CANCELLED`. Add unit tests proving concurrent checkouts for the last item produce strictly one winner, double-release is idempotent, converted holds are never swept, and orphaned holds are recovered.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/stock-holds.service.ts`, `apps/api/src/payments/stock-holds.service.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added `@Cron(CronExpression.EVERY_MINUTE)` `sweepOrphanedHolds()` with re-entrancy guard to recover abandoned `HELD` reservations and cancel unpaid expired orders while skipping `PAID`/`DELIVERED`/`COMPLETED` orders.
  - Verified concurrent checkout race for the last 1 unit yields strictly 1 winner and 1 `OUT_OF_STOCK` rejection, and double-release is strictly idempotent.
- **Tests Added:** `stock-holds.service.spec.ts` (3 tests).
- **Deferred:** None.

### T3.4 — Late approval and duplicates

**Goal & Acceptance Criteria:** Ensure that (1) when a late Paystack `charge.success` arrives after an order expired and stock is gone, an automatic Paystack refund is issued, `refund_ref` and `Refund` record are stored, the buyer is notified via SMS, and no escrow record is created; and (2) when two successful payments hit the same payment or same order, the extra charge is automatically refunded with stored refund reference, buyer SMS, and zero double escrow records. Cover both paths with unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/payments.service.ts`, `apps/api/src/payments/late-and-duplicate-payments.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added cross-payment already-paid-order guard so a second payment attempt hitting an already-paid order automatically issues a Paystack refund, records `refund_ref` + `Refund`, texts the buyer, and creates zero double escrow entries.
  - Verified late approvals after expiry when stock is gone issue automatic refunds + SMS + stored `refund_ref` with zero escrow creation.
- **Tests Added:** `late-and-duplicate-payments.spec.ts` (3 tests).
- **Deferred:** None.

### T4.1 — SMS service

**Goal & Acceptance Criteria:** Implement a provider-agnostic `SmsGatewayService` backed by a `SmsProviderAdapter` interface, with Arkesel as primary Ghana SMS adapter, Hubtel as fallback adapter, retry with exponential backoff, automatic failover, and delivery status logging to `sms_delivery_logs` (masked phone only, never full phone or OTP text). Swapping providers requires changes only inside an adapter.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/sms/sms-provider.interface.ts`, `apps/api/src/sms/arkesel-sms.adapter.ts`, `apps/api/src/sms/hubtel-sms.adapter.ts`, `apps/api/src/sms/sms-gateway.service.ts`, `apps/api/src/sms/sms.module.ts`, `apps/api/src/sms/sms-gateway.service.spec.ts`, `apps/api/src/app.module.ts`, `apps/api/.env.example`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Created global `SmsModule` with `SmsProviderAdapter` interface, `ArkeselSmsAdapter` (primary), `HubtelSmsAdapter` (optional fallback), exponential backoff retry, automatic failover, and `sms_delivery_logs` persistence storing masked phone (`024****567`) only.
- **Tests Added:** `sms-gateway.service.spec.ts` (3 tests).
- **Deferred:** None.

### T4.2 — OTP service

**Goal & Acceptance Criteria:** Implement `OtpService` issuing 6-digit OTP challenges with 5-minute TTL, bcrypt hash at rest in `otp_challenges`, max 5 attempts per challenge, 45s resend cooldown (30–60s), per-phone / per-IP / per-device rate limits, restricted strictly to `+233` numbers by default, formatted for WebOTP (`Your Verndly code is 123456. @verndly.com #123456`). Cover expiry, attempt lockout, resend cooldown, replay of a consumed code, and non-Ghana number rejection in unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/sms/otp.service.ts`, `apps/api/src/sms/otp.service.spec.ts`, `apps/api/src/sms/sms.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Implemented `OtpService` with 6-digit `randomInt`, 5-minute TTL, bcrypt hashing at rest, atomic `consumed_at` single-use verification, max 5 attempts lockout, 45s default resend cooldown (configurable 30–60s via `OTP_RESEND_COOLDOWN_SECONDS`), per-phone/IP/device rate limits, Ghana `+233`-only enforcement, and WebOTP format (`Your Verndly code is 123456. @verndly.com #123456`).
- **Tests Added:** `otp.service.spec.ts` (6 tests covering WebOTP format, bcrypt hash, single-use replay block, cooldown, expiry, 5-attempt lockout, non-Ghana rejection).
- **Deferred:** None.

### T4.3 — Abuse controls

**Goal & Acceptance Criteria:** Implement `GuestAbuseControlService` with env-configurable thresholds: (1) velocity-gated invisible CAPTCHA hook activating only after `GUEST_CAPTCHA_VELOCITY_THRESHOLD` attempts in the window, (2) repeated failed-charge cooldown per wallet (`GUEST_WALLET_FAIL_THRESHOLD` / `GUEST_WALLET_FAIL_WINDOW_MINUTES`), and (3) optional first guest order value cap (`GUEST_FIRST_ORDER_CAP_GHS`). Every block returns a stable code and calm, non-accusatory message. Wire into `GuestCheckoutService` and cover all controls with unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/guest-abuse-control.service.ts`, `apps/api/src/payments/guest-abuse-control.service.spec.ts`, `apps/api/src/payments/guest-checkout.service.ts`, `apps/api/src/payments/guest-checkout.controller.ts`, `apps/api/src/payments/payments.module.ts`, `apps/api/.env.example`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Implemented env-configurable `GuestAbuseControlService` with velocity-gated CAPTCHA (`GUEST_CAPTCHA_VELOCITY_THRESHOLD`), repeated failed-charge wallet cooldown (`GUEST_WALLET_FAIL_THRESHOLD`, `GUEST_WALLET_FAIL_WINDOW_MINUTES`), and optional first guest order cap (`GUEST_FIRST_ORDER_CAP_GHS`, 0 = off).
  - All rejection messages are calm and non-accusatory with stable error codes (`CAPTCHA_REQUIRED`, `CAPTCHA_INVALID`, `WALLET_COOLDOWN`, `GUEST_FIRST_ORDER_CAP_EXCEEDED`).
- **Tests Added:** `guest-abuse-control.service.spec.ts` (3 tests); verified `guest-checkout.service.spec.ts` (6 tests).
- **Deferred:** None.

### T5.1 — Post-payment claim

**Goal & Acceptance Criteria:** Implement post-payment guest account claim (`POST /auth/claim-guest` + `POST /auth/claim-guest/otp`, guarded by `GUEST_CHECKOUT_ENABLED`). After payment reaches `paid`, allow one-tap passwordless account creation/session issue when `wallet_phone_e164 === contact_phone_e164` (payment proves phone ownership). Whenever `wallet_phone_e164 !== contact_phone_e164`, strictly require a verified SMS OTP (`purpose: 'claim'`) before creating/linking the account or attaching any orders matching `contact_phone_e164`. Tests prove a typed-in stranger's number cannot claim orders without OTP.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/auth/dto/phone-auth.dto.ts`, `apps/api/src/auth/phone-auth.service.ts`, `apps/api/src/auth/phone-auth.controller.ts`, `apps/api/src/auth/phone-auth.service.spec.ts`, `apps/api/src/auth/auth.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added `POST /auth/claim-guest` and `POST /auth/claim-guest/otp` guarded by `GuestCheckoutEnabledGuard` and payment/guest token verification.
  - One-tap passwordless account creation/link when `wallet_phone_e164 === contact_phone_e164` and `state === 'paid'`; strictly requires SMS OTP (`OTP_REQUIRED_FOR_CLAIM`) whenever wallet != contact so a typed-in stranger's phone can never claim orders.
  - Attaches unclaimed orders (`buyer_id: null`, `contact_phone_e164 === verifiedPhone`) only after verification and issues standard Verndly JWT.
- **Tests Added:** `phone-auth.service.spec.ts` (4 tests).
- **Deferred:** None.

### T5.2 — Phone + OTP login

**Goal & Acceptance Criteria:** Implement flag-guarded phone + OTP login (`POST /auth/phone/otp`, `POST /auth/phone/verify`) issuing Verndly's standard JWT session, plus returning-phone detection at checkout (`POST /auth/phone/check`) returning only `{ returning, maskedPhone, prompt }` with zero PII leaked prior to fresh OTP verification (recycled-number safe). Existing email/password login remains completely untouched.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/auth/dto/phone-auth.dto.ts`, `apps/api/src/auth/phone-auth.service.ts`, `apps/api/src/auth/phone-auth.controller.ts`, `apps/api/src/auth/phone-auth.service.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added `POST /auth/phone/check`, `POST /auth/phone/otp`, and `POST /auth/phone/verify` (all flag-guarded, leaving email/password `POST /auth/login` untouched).
  - Returning-phone check returns strictly `{ returning, maskedPhone, prompt }` with zero PII so recycled numbers never reveal addresses or order history prior to fresh OTP verification.
- **Tests Added:** 2 new tests in `phone-auth.service.spec.ts` (6 total passing).
- **Deferred:** None.

### T5.3 — Guest tracking and escrow actions

**Goal & Acceptance Criteria:** Implement flag-guarded guest order tracking (`GET /guest/orders/:id`) authorized by high-entropy token (SHA-256 hash stored in `orders.guest_token_hash`) returning read-only status without PII, plus OTP-gated escrow actions (`POST /guest/orders/:id/otp`, `POST /guest/orders/:id/confirm-delivery`, `POST /guest/orders/:id/dispute`) requiring both the tracking token AND a verified `escrow_action` SMS OTP. Reuses the exact same `PaymentsService.releaseEscrowForOrder()` and `ReturnRequest` escrow rules as signed-in orders. Tests prove a forwarded tracking link alone cannot confirm delivery or open a dispute.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/order/dto/guest-order.dto.ts`, `apps/api/src/order/guest-orders.service.ts`, `apps/api/src/order/guest-orders.controller.ts`, `apps/api/src/order/guest-orders.service.spec.ts`, `apps/api/src/order/order.module.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Added `GET /guest/orders/:id` (read-only status, zero buyer PII) and OTP-gated `POST /guest/orders/:id/otp`, `POST /guest/orders/:id/confirm-delivery`, and `POST /guest/orders/:id/dispute` (all flag-guarded).
  - Both confirm-delivery and dispute require the high-entropy tracking token AND a verified `escrow_action` SMS OTP; confirm-delivery calls `PaymentsService.releaseEscrowForOrder()` identically to signed-in orders.
- **Tests Added:** `guest-orders.service.spec.ts` (5 tests).
- **Deferred:** None.

### T6.1 — Single-page guest checkout

**Goal & Acceptance Criteria:** Remove the checkout sign-in wall strictly behind `isGuestCheckoutEnabled()` (flag off keeps existing behavior unchanged). Build a lightweight, mobile-first single-page guest checkout (`GuestCheckoutForm`) usable one-handed at 360px width with no horizontal scroll, white surface with red-700 accents, large tap targets, `inputMode="tel"`, live Ghana phone normalization, prefix-defaulted network selector (`MTN`, `Telecel`, `AirtelTigo`), returning-phone detection banner with optional OTP sign-in, persistent order summary, sticky mobile pay button, and `sessionStorage` draft persistence across reloads/errors.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/web/lib/utils/gh-phone.ts`, `apps/web/lib/api/index.ts`, `apps/web/lib/api/guest-checkout.ts`, `apps/web/components/checkout/GuestCheckoutForm.tsx`, `apps/web/app/cart/page.tsx`, `apps/web/app/cart/checkout/page.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Flag off (`isGuestCheckoutEnabled() === false`) leaves `/cart` and `/cart/checkout` 100% identical to before.
  - Flag on allows guests to proceed directly from `/cart` to single-page `GuestCheckoutForm` with `inputMode="tel"`, live E.164 normalization, MNP-safe network selector defaulted from prefix, returning-phone non-blocking banner with optional OTP sign-in, `sessionStorage` draft persistence, sticky mobile red-700 CTA, and 360px one-handed layout with no horizontal scroll.
  - Cart items are intentionally kept intact on submit so switching numbers or retrying preserves the buyer's cart until payment reaches `paid`.
- **Tests Added:** Web `type-check` and `eslint` (0 errors) passed.
- **Deferred:** None.

### T6.2 — Payment waiting screen at `/pay/[paymentId]`

**Goal & Acceptance Criteria:** Build `/pay/[paymentId]` covering all payment states: approve-on-phone (amount in `GH₵`, masked number, Verndly merchant, live countdown matching server expiry, network-specific USSD/approvals hint), enter-code (`autoComplete="one-time-code"`), resend/new prompt after 30s, use a different number (keeps cart), timeout with one-tap retry, failure with plain-language reason, and paid transition. Poll `GET /payments/:id` every 2–3s with backoff, resume cleanly after tab switch or reload, announce state changes via ARIA live region, and test every state transition in unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/web/lib/guest-checkout/waiting-state.ts`, `apps/web/lib/guest-checkout/waiting-state.test.mjs`, `apps/web/components/checkout/PaymentWaitingClient.tsx`, `apps/web/app/pay/[paymentId]/page.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Built `/pay/[paymentId]` covering `approve_on_phone`, `enter_code` (`autoComplete="one-time-code"`), `timeout` (one-tap retry), `failed`, `paid`, and `unauthorized` states.
  - Polls `GET /payments/:id` starting at 2.5s with backoff up to 6s, pauses when hidden and immediately refreshes on `visibilitychange`, restores from `sessionStorage` or `?token=` on reload, unlocks resend after 30s, keeps cart intact on "Use a different number", and announces state transitions via `aria-live="polite"`.
- **Tests Added:** `waiting-state.test.mjs` (3 tests); web `type-check` and `eslint` (0 errors) passed.
- **Deferred:** None.

### T6.3 — Confirmation and claim card

**Goal & Acceptance Criteria:** Build `OrderConfirmationClaimCard` rendered on confirmed payments at `/pay/[paymentId]`, showing the full order summary (`GH₵`), copyable/clickable tracking link (`/track/[orderId]?token=...`), SMS receipt note, and the T5.1 account-claim card ("Save my details for faster checkout") supporting both one-tap payment-verified claim and SMS OTP-verified claim. Also add the `/track/[orderId]` page for guest read-only tracking and OTP-gated escrow actions.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/web/components/checkout/OrderConfirmationClaimCard.tsx`, `apps/web/components/checkout/PaymentWaitingClient.tsx`, `apps/web/components/checkout/GuestOrderTrackClient.tsx`, `apps/web/app/track/[orderId]/page.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Rendered `OrderConfirmationClaimCard` on `/pay/[paymentId]` once `paid`, displaying order summary (`GH₵`), copyable & clickable tracking links (`/track/[orderId]?token=...`), SMS receipt notice, and the passwordless T5.1 claim card (one-tap when `canOneTapClaim`, SMS OTP flow otherwise).
  - Added `/track/[orderId]` page with read-only status + OTP-gated Confirm Delivery and Open Dispute forms.
- **Tests Added:** Web `type-check` and `eslint` (0 errors) passed.
- **Deferred:** None.

### T6.4 — Error copy

**Goal & Acceptance Criteria:** Create a single canonical error-map file (`apps/web/lib/guest-checkout/error-map.ts`) translating every provider and internal error code (insufficient balance, wrong PIN, not approved in time, network unavailable, number not registered for Mobile Money, OTP/abuse/stock/price codes) into friendly, plain-language copy. Never show raw provider text. Wire it into the guest checkout and waiting UI, and cover every code and fallback with unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/web/lib/guest-checkout/error-map.ts`, `apps/web/lib/guest-checkout/error-map.test.mjs`, `apps/web/components/checkout/GuestCheckoutForm.tsx`, `apps/web/components/checkout/PaymentWaitingClient.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Created single canonical `GUEST_CHECKOUT_ERROR_MAP` + `resolveGuestErrorCopy()` covering insufficient balance, wrong PIN, approval timeout, network unavailable, unregistered wallet, OTP/abuse/stock/price codes, with strict fallback to `UNKNOWN_PAYMENT_ERROR` (raw provider text never shown).
  - Wired `resolveGuestErrorCopy` into `GuestCheckoutForm` and `PaymentWaitingClient`.
- **Tests Added:** `error-map.test.mjs` (2 tests); web `type-check` and `eslint` (0 errors) passed.
- **Deferred:** None.

### T7.1 — Analytics events

**Goal & Acceptance Criteria:** Emit the 9 funnel events (`checkout_started`, `guest_phone_entered`, `payment_initiated`, `payment_approved`, `payment_failed` with `code` + `network`, `payment_timeout`, `otp_sent`, `otp_verified`, `account_claimed`) including `network` and `deviceClass` while strictly excluding all personal data. Guarantee once-per-action emission via deduplication keys and verify in unit tests.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/web/lib/guest-checkout/analytics.ts`, `apps/web/lib/guest-checkout/analytics.test.mjs`, `apps/web/components/checkout/GuestCheckoutForm.tsx`, `apps/web/components/checkout/PaymentWaitingClient.tsx`, `apps/web/components/checkout/OrderConfirmationClaimCard.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Implemented `createGuestCheckoutTracker` + `guestCheckoutAnalytics.trackOnce()` emitting all 9 events with `network`, `deviceClass`, and error `code`, stripping any PII keys as defense-in-depth, and deduplicating by `event:actionKey` so re-renders/polls never double-fire.
- **Tests Added:** `analytics.test.mjs` (2 tests); web `type-check` and `eslint` (0 errors) passed.
- **Deferred:** None.

### T7.2 — End-to-end tests

**Goal & Acceptance Criteria:** Implement a full end-to-end test suite (`apps/api/src/payments/guest-checkout-e2e.spec.ts`) wiring real NestJS services end-to-end (checkout → charge → OTP submit → webhook/reconciliation → escrow → stock holds → late refund → claim with/without OTP → guest tracking/escrow actions) covering: happy path per network (`mtn`, `vod`, `atl`), wrong OTP code then retry, timeout then retry, lost webhook recovery, duplicate submit idempotency, late approval automatic refund, and account claim with and without OTP. Must pass cleanly in CI (`pnpm --filter @vendly/api test`).

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `apps/api/src/payments/guest-checkout-e2e.spec.ts`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Built full end-to-end orchestration suite wiring all real NestJS services (`GuestCheckoutService`, `GuestPaymentsService`, `PaymentsService`, `PaymentReconciliationService`, `StockHoldsService`, `PaymentStateMachineService`, `PaystackChargeService`, `PhoneAuthService`, `OtpService`, `SmsGatewayService`) against a stateful in-memory store and mocked Paystack HTTP layer.
  - Verified all required E2E flows: MTN/Telecel/AirtelTigo happy paths, wrong OTP + retry, timeout + stock release + retry, lost webhook recovered by reconciliation, duplicate submit single charge, late approval automatic refund with zero escrow, and claim with & without OTP.
- **Tests Added:** `guest-checkout-e2e.spec.ts` (6 E2E flows) + verified all 12 web guest-checkout tests pass.
- **Deferred:** None.

### T7.3 — Security review pass

**Goal & Acceptance Criteria:** Audit webhook signature handling, idempotency, rate limits, token storage, PII in logs, authorization on every new endpoint, CORS, and feature-flag disabling of all new API and web routes. Fix any discovered gaps and record the complete checklist in `docs/guest-checkout/SECURITY.md`.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `docs/guest-checkout/SECURITY.md`, `apps/api/src/payments/guest-checkout.service.ts`, `apps/web/app/pay/[paymentId]/page.tsx`, `apps/web/app/track/[orderId]/page.tsx`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Completed full security checklist covering webhook HMAC-SHA512 raw body, amount/currency verification, idempotency, rate limits, SHA-256/bcrypt token & OTP hashing, log PII masking, authorization, CORS, and feature-flag kill-switch.
  - Remediated 2 findings during audit: (1) bound cached idempotency replay token exposure to matching `contactPhoneE164`, and (2) gated `/pay/[paymentId]` and `/track/[orderId]` server routes with `isGuestCheckoutEnabled()` → `notFound()`.
- **Tests Added:** Re-verified `guest-checkout.service.spec.ts` + `guest-checkout-e2e.spec.ts` (12 tests) + API & Web `type-check`.
- **Deferred:** Production Redis (`REDIS_URL`) and Turnstile `CAPTCHA_VERIFY_SECRET` configuration tracked in rollout doc.

### T7.4 — Rollout plan

**Goal & Acceptance Criteria:** Write an operator-ready `docs/guest-checkout/ROLLOUT.md` covering ~20% canary enablement, concrete success metrics (checkout completion, approval rate per network, time to approve, OTP verification rate, account claim rate, repeat purchase), explicit rollback steps, and a 48-hour monitoring runbook executable by an engineer who did not write the code.

- **Date:** 2026-12-07
- **Status:** Completed
- **Files Changed:** `docs/guest-checkout/ROLLOUT.md`, `docs/guest-checkout/TASKS.md`, `docs/guest-checkout/PROGRESS.md`
- **Decisions Made:**
  - Documented full pre-flight checklist, 0% dogfood → 20% canary → 50% → 100% rollout schedule, SQL monitoring queries, 48-hour watch list, success metrics table, and zero-downtime 2-step rollback procedure (web first, 15-min API drain, keep DB tables intact).
- **Tests Added:** N/A (documentation); final full API test suite + API build + Web build + Web tests verification executed.
- **Deferred:** Live staging PostgreSQL up/down execution (no local `psql` binary in workspace; tracked in Stage A pre-flight).
