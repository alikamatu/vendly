# Verndly Admin Dashboard

Internal operations console for the Verndly marketplace, built with Next.js (App Router) and Tailwind CSS.

## Running Locally

From the monorepo root:

```bash
pnpm --filter @vendly/admin dev
```

Open `http://localhost:3002`.

## Environment Variables

- `NEXT_PUBLIC_API_URL` (falls back to `NEXT_PUBLIC_VENDLY_API_URL` or `VENDLY_API_URL`)
- `NEXT_PUBLIC_VENDLY_ADMIN_TOKEN` (falls back to `VENDLY_ADMIN_TOKEN`)
- `NEXT_PUBLIC_STORE_URL`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## Operational Modules

- **Overview & Analytics**: Real-time marketplace GMV, order velocity, verified store counts, and audit activity.
- **Seller Verification Approvals**: Review Ghana Card, sales proof, or storefront links; approving a seller unlocks storefront ordering and automatically grants **30 days of complimentary Verndly Pro**.
- **Orders, Returns & 3-Day Escrow**: Inspect order timelines, `ESCROW_PAID` released states, escalated return disputes, and refund confirmations.
- **Payments & Payouts (`/payments`)**: Advanced tabs for Paystack transactions, double-entry ledger entries, reconciliation, and manual payout retries.
- **Catalog, Users & Safety Reports**: Moderate products and 14×72 categories, manage user roles/suspensions/2FA/Pro status, moderate verified reviews & homepage **Seller Experience Reviews**, and resolve buyer safety reports.
- **Communications & Notifications (`/notifications`, `/sms`, `/email`)**:
  - **Admin SMS Center**: Send targeted or broadcast SMS messages via Arkesel and inspect delivery history.
  - **Admin Email Broadcast & Preview**: Compose and preview transactional/broadcast emails before sending via Resend.
  - **Notification Center**: Filter, read-all, archive, save, broadcast, or send direct in-app notifications.
