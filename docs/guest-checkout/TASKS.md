# Verndly Guest / Phone-Number Checkout — Task Checklist

## PHASE 0: Recon

- [x] **T0.1** Map the current checkout (`docs/guest-checkout/RECON.md`)
- [x] **T0.2** Add the feature flag (`GUEST_CHECKOUT_ENABLED` readable by API and web, default off)

## PHASE 1: Data layer

- [x] **T1.1** Migrations (`users`, `orders`, `payments`, `stock_holds`, `otp_challenges`, indexes)
- [x] **T1.2** Phone utility (`normalizeGhPhone()`, `detectNetworkDefault()` shared between web and API)
- [x] **T1.3** Payment state machine (single service with strict allowed/forbidden transitions)

## PHASE 2: Paystack charging

- [x] **T2.1** Charge service (`PaystackChargeService.chargeMobileMoney()`)
- [x] **T2.2** OTP submit (`POST /payments/:id/otp` -> Paystack `/charge/submit_otp`)
- [x] **T2.3** Guest checkout endpoint (`POST /checkout/guest`, flag-guarded, idempotent, stock reservation)
- [x] **T2.3b** Payment status endpoint (`GET /payments/:id`, token-authorized)

## PHASE 3: Webhook, reconciliation, stock

- [x] **T3.1** Webhook handler (`POST /webhooks/paystack`, raw-body HMAC SHA512, dedupe, amount/currency verify, escrow, SMS)
- [x] **T3.2** Reconciliation job (every-minute cron checking expired `awaiting_approval` / `awaiting_otp`)
- [x] **T3.3** Stock holds (reserve on checkout, release on fail/expire/cancel, convert on paid, orphan sweep)
- [ ] **T3.4** Late approval and duplicates (auto Paystack refund + SMS, no double escrow)

## PHASE 4: SMS and OTP

- [ ] **T4.1** SMS service (provider-agnostic interface, primary + fallback Ghana SMS adapters, retry/backoff, delivery logs)
- [ ] **T4.2** OTP service (6-digit, 5m TTL, hashed at rest, max 5 attempts, 30-60s cooldown, rate limits, WebOTP format)
- [ ] **T4.3** Abuse controls (velocity-gated CAPTCHA hook, repeated failed charge block, optional first guest order cap)

## PHASE 5: Account claim and access

- [ ] **T5.1** Post-payment claim (one-tap if wallet==contact & paid, else OTP; attach orders only after verified)
- [ ] **T5.2** Phone + OTP login (existing session mechanism, returning-phone detection at checkout, recycled-number safety)
- [ ] **T5.3** Guest tracking and escrow actions (high-entropy token hash for read-only status; token + OTP for confirm delivery/dispute)

## PHASE 6: Frontend

- [ ] **T6.1** Single-page guest checkout (flag-gated, phone normalization, network selector, persistent summary, sticky mobile CTA)
- [ ] **T6.2** Payment waiting screen at `/pay/[paymentId]` (all states, polling with backoff, reload resume, ARIA live announcements)
- [ ] **T6.3** Confirmation and claim card (order summary, tracking link, receipt note, T5.1 claim card)
- [ ] **T6.4** Error copy (single error-map file mapping provider/internal codes to friendly messages, covered by tests)

## PHASE 7: Hardening and rollout

- [ ] **T7.1** Analytics events (`checkout_started`, `guest_phone_entered`, `payment_initiated`, `payment_approved`, `payment_failed`, `payment_timeout`, `otp_sent`, `otp_verified`, `account_claimed`)
- [ ] **T7.2** End-to-end tests (networks, wrong code, timeout/retry, lost webhook, duplicate submit, late approval refund, claim)
- [ ] **T7.3** Security review pass (`docs/guest-checkout/SECURITY.md`)
- [ ] **T7.4** Rollout plan (`docs/guest-checkout/ROLLOUT.md`)
