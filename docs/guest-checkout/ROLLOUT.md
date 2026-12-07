# Verndly Guest / Phone-Number Checkout — Rollout Plan (T7.4)

_Executable runbook for launching Verndly Guest Mobile Money Checkout safely._

## 1. Pre-Flight Checklist (Before Enabling Traffic)

1. **Database Migration Verification (Staging First)**
   - Snapshot staging PostgreSQL database.
   - Verify `apps/api/prisma/migrations/20261207_guest_checkout.sql` runs cleanly on a copy of production schema and check existing `users` & `orders` row counts are untouched.
   - Verify rollback script `apps/api/prisma/sql/20261207_guest_checkout.down.sql` runs cleanly on staging copy, then re-apply UP migration.
   - Note: `PrismaService.onModuleInit()` automatically applies pending `.sql` files in `apps/api/prisma/migrations/` on API boot. Deploy API first with `GUEST_CHECKOUT_ENABLED=false` so the schema is live while all guest routes remain dark (`404`).

2. **Required Environment Variables**
   - **API (`apps/api`)**:
     - `PAYSTACK_SECRET_KEY` (live `sk_live_...`), `PAYSTACK_BASE_URL=https://api.paystack.co`
     - `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID=Verndly`, `ARKESEL_SANDBOX=false`
     - `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`, `HUBTEL_SENDER_ID=Verndly` (fallback SMS)
     - `REDIS_URL` (strongly recommended for multi-replica OTP cooldowns, velocity CAPTCHA, and idempotency replay)
     - `GUEST_CHECKOUT_ENABLED=true` (keep `false` until canary step)
     - `OTP_RESEND_COOLDOWN_SECONDS=45`
     - `GUEST_CAPTCHA_VELOCITY_THRESHOLD=4`, `GUEST_CAPTCHA_VELOCITY_WINDOW_MINUTES=10`
     - `GUEST_WALLET_FAIL_THRESHOLD=4`, `GUEST_WALLET_FAIL_WINDOW_MINUTES=30`
     - `GUEST_FIRST_ORDER_CAP_GHS=1000` (recommended initial launch cap; set `0` to disable once confident)
     - `CAPTCHA_VERIFY_SECRET` (Cloudflare Turnstile secret)
     - `FRONTEND_URL=https://verndly.com`
   - **Web (`apps/web`)**:
     - `NEXT_PUBLIC_API_URL=https://api.verndly.com`
     - `GUEST_CHECKOUT_ENABLED=true` / `NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED=true` (gated during canary)

3. **Paystack Webhook & Cron Verification**
   - Confirm Paystack live dashboard webhook URL points to `https://api.verndly.com/webhooks/paystack` with events `charge.success`, `charge.failed`, `transfer.success`, `transfer.failed`, `refund.processed`, `refund.failed`.
   - Confirm API server logs show every-minute cron jobs (`PaymentReconciliationService`, `StockHoldsService`) running without errors.

---

## 2. Phased Rollout (~20% Canary → 50% → 100%)

### Stage A: Internal Dogfood (0% Public Traffic, 24h)

- Enable `GUEST_CHECKOUT_ENABLED=true` on staging (or preview Vercel deployment pointing to live-mode test store).
- Execute one real GH₵ 1.00 purchase on **MTN MoMo**, **Telecel Cash**, and **AirtelTigo Money**, confirming:
  - Prompt arrives within 10s; approval updates `/pay/[paymentId]` within 5s.
  - Escrow ledger entries (`LEDGER_ORDER_CREDIT_*`, `LEDGER_FEE_*`) and `vendor_balance_snapshots.pending_balance` match signed-in orders to the pesewa.
  - Buyer receives SMS receipt; seller receives SMS + in-app order alert.
  - One-tap account claim signs the buyer in and attaches the order under `/orders`.

### Stage B: ~20% Production Traffic Canary (48 Hours)

- Enable `GUEST_CHECKOUT_ENABLED=true` on the API (`apps/api`) so all backend endpoints, reconciliation cron, and webhook handling are active.
- Route **~20% of unauthenticated web traffic** to the guest checkout experience (via Vercel Edge Config / traffic split cookie `verndly_gc_bucket` hashing visitor session ID `hash % 100 < 20` controlling `NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED` or canary Vercel deployment).
- Set conservative initial guardrail: `GUEST_FIRST_ORDER_CAP_GHS=1000`.

### Stage C: Expand to 50% → 100%

- Promote to **50%** after 48h only if all Stage B health gates below are green.
- Promote to **100%** after another 48h of clean metrics, then evaluate raising or removing `GUEST_FIRST_ORDER_CAP_GHS`.

---

## 3. Success Metrics & Health Gates

Track via the `verndly:guest_checkout_analytics` events (`checkout_started`, `guest_phone_entered`, `payment_initiated`, `payment_approved`, `payment_failed`, `payment_timeout`, `otp_sent`, `otp_verified`, `account_claimed`) + PostgreSQL queries on `payments`, `orders`, `otp_challenges`, and `sms_delivery_logs`:

| Metric                              | Formula                                                               | Target / Guardrail                            |
| ----------------------------------- | --------------------------------------------------------------------- | --------------------------------------------- |
| **Checkout Completion Rate**        | `payment_approved / checkout_started`                                 | Lift ≥ +15% vs signed-in baseline             |
| **Approval Rate per Network**       | `payment_approved / payment_initiated` grouped by `mtn`, `vod`, `atl` | MTN ≥ 75%, Telecel ≥ 65%, AirtelTigo ≥ 65%    |
| **Time to Approve (p50 / p95)**     | `payments.paid_at - payments.created_at`                              | p50 ≤ 35s, p95 ≤ 140s                         |
| **OTP Verification Rate**           | `otp_verified / otp_sent`                                             | ≥ 80%                                         |
| **Post-Payment Claim Rate**         | `account_claimed / payment_approved`                                  | ≥ 45% (one-tap should exceed 60%)             |
| **30-Day Repeat Purchase Rate**     | Claimed phone accounts placing a 2nd paid order within 30d            | Track weekly cohort trend                     |
| **Webhook vs Reconciliation Ratio** | Reconciled-paid / total paid                                          | Reconciliation < 5% (spike = webhook outage!) |
| **Late-Approval Auto-Refund Rate**  | `payments.refund_ref IS NOT NULL` / total paid                        | < 0.5%                                        |

---

## 4. What to Watch in the First 48 Hours

1. **Paystack Webhook Health**: Watch `payment_logs` and API logs for `Invalid Paystack signature` or `amount mismatch` (any non-zero count requires immediate investigation).
2. **Reconciliation Recoveries**: If `Recovered lost webhook via Paystack verify` rises above 5% of paid orders, check Paystack webhook delivery logs / firewall / TLS immediately.
3. **Network-Specific Failure Codes**: Query `SELECT network, failure_code, COUNT(*) FROM payments WHERE state IN ('failed','expired') AND created_at > NOW() - INTERVAL '24 hours' GROUP BY 1, 2;` — watch for sudden spikes in `NETWORK_UNAVAILABLE` or `WALLET_NOT_REGISTERED` on a specific telco (especially Telecel voucher vs prompt behavior).
4. **SMS Delivery & Failover**: Query `SELECT provider, status, COUNT(*) FROM sms_delivery_logs WHERE created_at > NOW() - INTERVAL '24 hours' GROUP BY 1, 2;` — alert if failure rate > 5% or Hubtel fallback activates continuously.
5. **Orphaned Stock Holds**: Verify `stock_holds` has zero rows with `status = 'HELD' AND expires_at < NOW() - INTERVAL '5 minutes'` (proves the orphan sweep cron is healthy).
6. **Escrow Parity**: Spot-check 5 paid guest orders to confirm `orders.status = 'PAID'`, `transactions.status = 'SUCCESS'`, `payment_ledger_entries` has both `ORDER` credit and `FEE` debit, and `vendor_balance_snapshots.pending_balance` increased accurately.

---

## 5. Rollback Procedure (< 2 Minutes, Zero Downtime)

Trigger immediate rollback if: double escrow occurs, paid orders fail to settle, webhook verification breaks, or completion rate drops > 10% below baseline.

1. **Disable Web Entry Immediately**: Set `NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED=false` and `GUEST_CHECKOUT_ENABLED=false` on Vercel and redeploy (or flip canary split to 0%). New buyers immediately see the existing sign-in checkout flow.
2. **Drain In-Flight Payments (15 Minutes)**: Keep `GUEST_CHECKOUT_ENABLED=true` on the API for 15 minutes so buyers currently on `/pay/[paymentId]` or approving a MoMo prompt finish cleanly. Webhook settlement (`POST /webhooks/paystack`) and the reconciliation/stock-hold crons remain active even after the API flag is turned off!
3. **Disable API Guest Routes**: Set `GUEST_CHECKOUT_ENABLED=false` on the API (`apps/api`) and restart. All `/checkout/guest`, `/payments/:id*`, `/auth/claim-guest*`, `/auth/phone/*`, and `/guest/orders/*` endpoints immediately return `404 GUEST_CHECKOUT_DISABLED`.
4. **Do NOT Drop Database Tables on Rollback**: Leave the schema migration in place so existing guest orders continue through normal 3-day escrow release, seller fulfillment, and refunds without data loss. Only run `apps/api/prisma/sql/20261207_guest_checkout.down.sql` in non-production environments with zero guest orders.
