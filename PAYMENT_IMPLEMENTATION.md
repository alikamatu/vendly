# Verndly Payment Implementation & Setup

Verndly uses a custom **Custodial Escrow (Hold-and-Release)** payment flow powered by Paystack, backed by a double-entry financial ledger and a **3-day buyer inspection window**.

This document outlines how payments are collected, held, released (`ESCROW_PAID`), refunded, and settled, along with the Paystack configuration required to run this flow.

## 1. Fee Structure & Economics

- **Flat 4% All-In Seller Fee**: Verndly deducts a flat **4%** platform fee on completed orders across every category, which **includes Paystack's 1.95% collection fee**. Sellers keep **96%** of the product subtotal.
- **Zero Buyer Escrow Surcharge**: Buyers pay 0% platform/escrow fee at checkout.
- **Paystack Payout Transfer Fees**: Standard Paystack settlement transfer fees (GHS 1 for Mobile Money, GHS 8 for bank transfers) apply when payouts are disbursed.
- **Delivery Fees**: Seller-configured flat or distance-based delivery fees (calculated from store coordinates) are included at checkout and settled with the order.

## 2. Escrow Flow Overview

1. **Checkout (Escrow Hold)**:
   - The buyer checks out via Paystack (MTN Mobile Money, Telecel Cash, AirtelTigo Money, Visa, or Mastercard).
   - Verndly collects the full order amount into its custodial Paystack balance rather than auto-splitting immediately to subaccounts.
2. **Payment Success (`charge.success`)**:
   - The `/webhooks/paystack` webhook verifies the raw-body HMAC-SHA512 signature (`crypto.timingSafeEqual`) and atomically deduplicates on `payment_logs.event_id`.
   - The platform calculates the 4% platform fee and net seller payout, records `Transaction` + `PaymentLedgerEntry` entries, credits the seller's `pending_balance` (escrow hold), deducts variant/product stock, and sends email + Arkesel SMS order alerts to the seller.
3. **Delivery & 3-Day Escrow Inspection Window**:
   - When the order status becomes `DELIVERED`, the buyer's **3-day inspection window** (`escrow_release_days = 3` default) begins while funds remain protected in `pending_balance`.
   - Escrow releases **immediately** if the buyer confirms receipt (`POST /orders/:id/confirm-delivery`) or an admin completes the order, or **automatically** after 3 days with no open return request via the hourly `OrderService.sweepMaturedEscrowOrders` cron (`POST /cron/escrow/release`).
   - Upon release, the order's payment state transitions to **`ESCROW_PAID`** (preserving a clear record that escrow funds were released), funds move from `pending_balance` to `available_balance`, a `Payout` record is created, and automatic transfer via Paystack Transfers API is attempted when payout mode is `AUTO`.
4. **Settlement (`transfer.success`)**:
   - Paystack sends `transfer.success`; the `Payout` record is marked `SUCCESS` and the seller is notified.
5. **Returns & Refunds (`refund.processed`)**:
   - If a buyer submits a valid return claim within the 3-day window (`POST /orders/:id/return`) and it is approved (or resolved via admin escalation `POST /orders/:id/return/escalate`), Verndly initiates a Paystack refund back to the buyer's original MoMo or card account and updates the order/ledger once confirmed (`POST /orders/:id/return/confirm-refund` or `refund.processed`).

_Note: If a seller's payout mode is `MANUAL` or an automatic transfer fails, admins can retry or process the payout from the Admin Dashboard (`/payments`)._

## 3. Paystack Setup Requirements

### API Keys

Configure your Paystack Secret Key in `apps/api/.env`:

```env
PAYSTACK_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### Webhooks

Configure your webhook URL in the Paystack Dashboard:

`https://<your-api-domain>/webhooks/paystack`

Enable the following events:

- `charge.success` (Handles order payments, promotions, and Pro subscriptions)
- `transfer.success` (Handles final payout settlement to sellers)
- `transfer.failed` (Alerts the system if a seller payout bounces)
- `refund.processed` / `refund.failed` (Handles buyer escrow refunds)

### Transfers & Balance

Because Verndly initiates seller payouts from the platform balance:

- Activate the **Transfers API** on your Paystack account.
- Keep sufficient settlement balance in Paystack to cover matured escrow payouts.

## 4. Manual Payouts & Administration

Failed, pending, or manual payouts appear in the Admin Dashboard (`/payments`) under the **Payouts** tab (alongside Transactions, Ledger, and Reconciliation tabs):

- Click **Process Transfer** / **Retry Payout** (`POST /payments/payouts/:id/retry`, audit-logged) to trigger the Paystack Transfers API.
- Admins can also run `POST /payments/transactions/:id/reconcile` to reconcile discrepancies against Paystack.

## 5. Seller Payout Details & Verification

Sellers configure their Mobile Money or bank account details in their Verndly store settings and verify changes via OTP (`POST /stores/payout-details/request-verification` → `POST /stores/payout-details/confirm`).

- Verndly generates a Paystack **Transfer Recipient** on the fly before initiating transfers.
- If payout details are incomplete, released funds remain safely in the seller's `available_balance` until verified details are provided or settled manually by an admin.
