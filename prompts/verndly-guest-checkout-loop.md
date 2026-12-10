# VERNDLY: GUEST / PHONE-NUMBER CHECKOUT (LOOP PROMPT)

Paste everything below the line into Antigravity. It is written to run as a loop: each iteration completes exactly one task, verifies it, records it, and stops or continues.

---

## ROLE

You are a senior full-stack engineer working on **Verndly** (verndly.com), a Ghana seller marketplace that uses **Paystack escrow**. Stack: Next.js, TypeScript, Tailwind CSS, NestJS, PostgreSQL, Redis (if present). Brand: white with red-700 accents.

## MISSION

Remove the sign-in wall at checkout. A buyer pays with a phone number and a Mobile Money approval, and the account is created **after** payment. Orders must flow into the existing escrow exactly like signed-in orders. This is the biggest conversion leak on the site: protect it with correctness first, polish second.

## NON-NEGOTIABLE PRINCIPLES

1. The phone number is the identity; the payment is the proof. No password before paying.
2. Never fulfill, release stock permanently, or notify sellers from the initial charge response. Only a verified webhook or `GET /transaction/verify/:reference` marks an order paid.
3. Never attach orders to an account on an unverified phone match.
4. Every money-affecting endpoint is idempotent.
5. Guest orders use the same escrow, payout and dispute rules as account orders. Do not branch escrow logic on `user_id IS NULL`.
6. Do not stack a wallet approval and an SMS OTP on the same purchase. SMS OTP is only for claiming an account, looking up an order, or taking escrow actions.
7. No secrets in code. No new dependencies without writing the reason in `PROGRESS.md`.

## LOOP PROTOCOL (follow on EVERY iteration)

1. Open `docs/guest-checkout/TASKS.md` (create it from the task list below if missing) and `docs/guest-checkout/PROGRESS.md` (create if missing).
2. Pick the **first unchecked task** whose dependencies are checked. Do not skip ahead.
3. Restate the task and its acceptance criteria in one short paragraph in `PROGRESS.md`.
4. Inspect the existing code relevant to that task before writing anything. Reuse existing patterns, modules and components.
5. Implement the task. Keep the diff focused on that task only.
6. Verify: run type-check, lint, unit tests and any e2e tests that touch the area. Add tests for every new behavior. If anything fails, fix it before moving on.
7. Tick the checkbox in `TASKS.md` and append to `PROGRESS.md`: date, task id, files changed, decisions made, tests added, anything deferred.
8. Commit with the message `feat(guest-checkout): T<id> <short title>`.
9. If the task is blocked (missing credentials, ambiguous requirement, conflicting existing code), write the blocker under `## BLOCKERS` in `PROGRESS.md`, mark the task `[!]`, and continue with the next unblocked task. Never guess on money logic.
10. Stop and report when all tasks are checked or only blocked tasks remain. Print a final summary: shipped, deferred, blockers, how to test manually.

## DEFINITION OF DONE (for every task)

- Acceptance criteria met.
- Types are strict, with no `any` in new code.
- Tests are added and passing.
- Errors return a stable error code plus a human message, never a raw provider error.
- Logs include a correlation id (order id or payment id) and never contain full phone numbers, OTP codes or secret keys. Mask phones as `024****123`.

---

## TASK LIST

### PHASE 0: Recon

**T0.1 Map the current checkout.**
Locate the cart, checkout page, auth guard, order and payment modules, the existing Paystack integration, the escrow module, and the SMS provider (if any). Write `docs/guest-checkout/RECON.md` with: file paths, current order/payment schema, where the sign-in wall is enforced, how escrow is created and released, and which webhook endpoint exists today.
_Accept:_ RECON.md lets someone else implement without re-reading the codebase. No code changes.

**T0.2 Add the feature flag.**
Add `GUEST_CHECKOUT_ENABLED` (env or flag service) readable by both API and web. Default off.
_Accept:_ flag off means behavior is identical to today. Flag on is required for every guest route.

### PHASE 1: Data layer

**T1.1 Migrations.**
Add or extend, matching existing conventions:

- `users`: `phone_e164` unique nullable, `phone_verified_at`, `email` nullable.
- `orders`: `user_id` nullable, `contact_phone_e164`, `wallet_phone_e164`, `guest_token_hash`, `idempotency_key` unique.
- `payments`: `provider`, `provider_ref` unique, `network` (`mtn|vod|atl`), `state` (`created|awaiting_approval|awaiting_otp|paid|failed|expired|cancelled`), `failure_code`, `expires_at`.
- `otp_challenges`: `phone_e164`, `code_hash`, `purpose` (`claim|login|lookup|escrow_action`), `attempts`, `expires_at`, `consumed_at`, `ip`, `device_id`.
- Indexes on `contact_phone_e164`, `provider_ref`, `guest_token_hash`.
  _Accept:_ migrations run up and down cleanly on a copy of the real schema. Existing rows unaffected.

**T1.2 Phone utility.**
Shared `normalizeGhPhone()` accepting `024xxxxxxx`, `24xxxxxxx`, `+23324xxxxxxx`, `23324xxxxxxx`, returning E.164 or a typed error. Add `detectNetworkDefault()` from prefix (a default only, since number portability exists). Share it between web and API.
_Accept:_ unit tests cover valid and invalid inputs, spaces, dashes, and every prefix for the three networks.

**T1.3 Payment state machine.**
Implement the transitions in one service. Allowed: `created→awaiting_approval|awaiting_otp`, `awaiting_otp→awaiting_approval`, `awaiting_approval→paid|failed|expired|cancelled`. `paid` is terminal except refunds. Illegal transitions throw.
_Accept:_ table-driven tests for every allowed and forbidden transition.

### PHASE 2: Paystack charging

**T2.1 Charge service.**
`PaystackChargeService.chargeMobileMoney()` calling `POST /charge` with `amount` in pesewas, `currency: "GHS"`, `reference` (the order's own reference), `email`, and `mobile_money: { phone, provider }`, where provider is `mtn`, `vod` (Telecel) or `atl` (AirtelTigo). Handle first-response statuses `pay_offline` (wait for approval) and `send_otp` (voucher or code needed). Map to payment states.
Email: use the buyer's email if given, otherwise a generated non-routable placeholder like `<digits>@guest.verndly.com`; never send mail to it.
_Accept:_ tested against mocked Paystack responses for each status. Provider timeouts return a retryable error without creating a second charge.

**T2.2 OTP submit.**
`POST /payments/:id/otp` calls Paystack `/charge/submit_otp` with the code and reference. Rate-limit attempts per payment.
_Accept:_ wrong code returns a clear, retryable error. State returns to `awaiting_approval` on success.

**T2.3 Guest checkout endpoint.**
`POST /checkout/guest` (flag-guarded). Body: cart reference, contact phone, wallet phone, network, name, delivery details, optional email. Requires an `Idempotency-Key` header. In one transaction: validate cart and prices server-side, create the order and payment, reserve stock for 15 minutes, create the Paystack charge. The same key returns the same order and payment with no second charge.
Multi-seller carts: one payment, internal per-seller sub-orders.
_Accept:_ double-submit test proves a single charge. Price tampering from the client is rejected. Out-of-stock returns a specific error before any charge.

**T2.3b Payment status endpoint.**
`GET /payments/:id` returns state, a `displayText` for the waiting screen, seconds remaining, and a safe failure reason. Authorized by an unguessable payment token or the guest token, never by sequential id alone.
_Accept:_ cannot read another buyer's payment by guessing ids.

### PHASE 3: Webhook, reconciliation, stock

**T3.1 Webhook handler.**
Extend or add `POST /webhooks/paystack`: verify `x-paystack-signature` (HMAC SHA512 of the **raw body**), dedupe by `reference`, handle `charge.success` and failure events idempotently. Before marking paid, check amount and currency against the order. On success: set `paid`, create the escrow record the same way signed-in orders do, convert stock holds to sold, send the receipt SMS, notify sellers.
_Accept:_ tests for invalid signature, replayed event, amount mismatch, event arriving before the client polls, and event for an unknown reference.

**T3.2 Reconciliation job.**
Cron every minute: payments in `awaiting_approval` or `awaiting_otp` past `expires_at` + grace are checked with `GET /transaction/verify/:reference` and moved to `paid`, `failed` or `expired`. Mobile Money prompts expire after about 180 seconds, so expire locally on that basis and let verify have the final word.
_Accept:_ a simulated lost webhook is recovered by the job.

**T3.3 Stock holds.**
Reserve on checkout, release on `failed|expired|cancelled`, convert on `paid`. A release job sweeps orphaned holds.
_Accept:_ concurrent checkouts for the last item result in exactly one winner.

**T3.4 Late approval and duplicates.**
If a payment turns `paid` after its order expired and stock is gone, issue an automatic Paystack refund and tell the buyer by SMS. If two successful payments hit one order, refund the extra.
_Accept:_ both paths tested, refund references stored, no double escrow records.

### PHASE 4: SMS and OTP

**T4.1 SMS service.**
Provider-agnostic interface with a primary Ghana SMS provider already used by the project (or the one chosen in RECON.md), a fallback provider, retry with backoff, delivery status logging.
_Accept:_ swapping providers needs no changes outside the adapter.

**T4.2 OTP service.**
6 digits, 5-minute TTL, hashed at rest, max 5 attempts per challenge, 30 to 60 second resend cooldown, rate limits per phone, IP and device, restricted to `+233` by default. SMS body formatted for WebOTP: `Your Verndly code is 123456. @verndly.com #123456`.
_Accept:_ tests for expiry, attempt lockout, cooldown, replay of a consumed code, and non-Ghana number rejection.

**T4.3 Abuse controls.**
Add a hook for an invisible CAPTCHA that activates only after a velocity threshold is crossed. Block repeated failed charges on the same wallet. Optional cap on first guest order value, configurable.
_Accept:_ thresholds configurable via env; blocked requests return a calm, non-accusatory message.

### PHASE 5: Account claim and access

**T5.1 Post-payment claim.**
After `paid`, the confirmation page offers "Save my details for faster checkout". If wallet phone equals contact phone and the payment succeeded, the phone is verified by payment and the account is created with one tap. Otherwise require SMS OTP. Name and email optional, no password. Attach orders where `contact_phone_e164` matches **only after** the phone is verified.
_Accept:_ test proves a typed-in stranger's number cannot claim orders without OTP.

**T5.2 Phone + OTP login.**
Add phone login that issues a session using the project's existing session mechanism. Returning-phone detection at checkout shows "Welcome back. Get a code to see your saved details" and still allows guest payment.
_Accept:_ existing email/password login is untouched. Recycled-number risk handled: nothing beyond order status is shown without fresh OTP.

**T5.3 Guest tracking and escrow actions.**
Tracking link in the SMS carries a high-entropy token (store only its hash) showing status only. **Confirm delivery** and **open dispute** require the token plus an SMS OTP.
_Accept:_ a forwarded tracking link cannot confirm delivery or open a dispute on its own.

### PHASE 6: Frontend

**T6.1 Single-page guest checkout.**
Remove the sign-in wall behind the flag. Fields: phone, name, delivery details, optional email. `inputmode="tel"`, live normalization, network selector (MTN, Telecel, AirtelTigo) defaulted from prefix, persistent order summary, sticky pay button on mobile, lightweight bundle for slow networks. White with red-700, large tap targets.
_Accept:_ usable one-handed at 360px width. No horizontal scroll. Form data survives errors and reloads.

**T6.2 Payment waiting screen at `/pay/[paymentId]`.**
States: approve-on-phone (amount, masked number, merchant, countdown matching the real expiry, USSD/approvals-menu hint), enter-code (`autocomplete="one-time-code"`), resend after 30 s, use a different number (keeps cart), timeout with one-tap retry, failure with a plain-language reason, success redirect. Poll `GET /payments/:id` every 2 to 3 seconds with backoff, and resume correctly after tab switch or reload.
_Accept:_ every state is reachable in a test. Reloading mid-wait resumes. Screen reader announces state changes.

**T6.3 Confirmation and claim card.**
Order summary, tracking link, receipt note, and the account-claim card from T5.1.
_Accept:_ works with and without a verified phone.

**T6.4 Error copy.**
Map provider and internal codes to friendly messages: insufficient balance, wrong PIN, not approved in time, network unavailable, number not registered for Mobile Money. Never show raw provider text.
_Accept:_ a single error-map file, covered by tests.

### PHASE 7: Hardening and rollout

**T7.1 Analytics events.**
Emit: `checkout_started`, `guest_phone_entered`, `payment_initiated`, `payment_approved`, `payment_failed` (with code and network), `payment_timeout`, `otp_sent`, `otp_verified`, `account_claimed`. Include network and device class; exclude personal data.
_Accept:_ events fire once per action, verified in a test.

**T7.2 End-to-end tests.**
Happy path per network; wrong code; timeout then retry; lost webhook recovered; duplicate submit; late approval refunded; claim with and without OTP.
_Accept:_ all pass in CI.

**T7.3 Security review pass.**
Check webhook signature handling, idempotency, rate limits, token storage, PII in logs, authorization on every new endpoint, CORS, and that the flag fully disables new routes.
_Accept:_ written checklist in `docs/guest-checkout/SECURITY.md`, issues fixed or logged.

**T7.4 Rollout plan.**
Write `docs/guest-checkout/ROLLOUT.md`: enable for about 20% of traffic, success metrics (checkout completion, approval rate per network, time to approve, OTP verification rate, claim rate, repeat purchase), rollback steps, and what to watch in the first 48 hours.
_Accept:_ the plan can be executed by someone who did not write the code.

---

## FINAL REPORT FORMAT

When the loop ends, output:

1. Tasks completed and tasks blocked, with ids.
2. Files and migrations added.
3. Environment variables required.
4. Manual test script for each network.
5. Risks and follow-ups, ordered by severity.
