# Verndly Guest Checkout — Codebase Recon (T0.1)

_Generated 2026-12-07. No code modified._

## 1. Repository & Stack Overview

Monorepo managed with `pnpm` + Turborepo:

- **API (`apps/api`, `@vendly/api`)**: NestJS 11, TypeScript, Prisma 7 (`@prisma/adapter-pg`, PostgreSQL), `@nestjs/schedule` (cron), `@nestjs/cache-manager` (`cache-manager-redis-yet` with in-memory fallback when `REDIS_URL` is unset), `@nestjs/throttler`, `libphonenumber-js`, `bcrypt`, `passport-jwt`, Jest (`pnpm --filter @vendly/api test`).
- **Web (`apps/web`, `@vendly/web`)**: Next.js 16.1.6 (App Router), React 18, TypeScript, Tailwind CSS 4, `libphonenumber-js`, `sonner`, `lucide-react`, `framer-motion`.
- **Admin (`apps/admin`)** and **Mobile (`apps/mobile`)** also exist in the monorepo.
- **Shared packages**: `packages/eslint-config`, `packages/typescript-config` (no shared runtime package yet — we can either add `packages/shared` or keep mirrored/shared modules).

### API Global Middleware / Envelope (`apps/api/src/main.ts`, `apps/api/src/app.module.ts`)

- `NestFactory.create(AppModule, { rawBody: true })` — `req.rawBody` (`Buffer`) is already enabled globally.
- `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- `AllExceptionsFilter` (`apps/api/src/common/filters/http-exception.filter.ts`) formats errors as `{ statusCode, timestamp, path, message: string[] }` (does not currently forward custom `code` field unless preserved — note for T2/T4/T6 error code stability!).
- `ApiResponseInterceptor` (`apps/api/src/common/interceptors/api-response.interceptor.ts`) wraps every JSON response in `{ data, meta }`.
- CORS allows `FRONTEND_URL`, `ADMIN_URL`, `verndly.com`, `*.vercel.app`, and `localhost`.

---

## 2. File Paths Map

### Cart & Checkout (Web)

- **Cart state (client-side `localStorage` key `vendly_cart`)**: `apps/web/lib/contexts/cart-context.tsx` — stores `CartItem[]`, groups by `storeLink` (`groupedByVendor`), no server-side cart table exists.
- **Cart page**: `apps/web/app/cart/page.tsx` — displays per-store cart groups, checks live product/variant stock, and triggers checkout via `handleCheckoutClick(group)`.
- **Checkout page**: `apps/web/app/cart/checkout/page.tsx` — single-store checkout (`/cart/checkout?store=<storeLink>`), reads `useAuth().token`, loads saved addresses, checks delivery reach & live stock, submits via `orderApi.createOrder(...)`, and launches Paystack Inline popup (`apps/web/lib/paystack.ts`).
- **Payment modal**: `apps/web/components/orders/PaymentProcessingModal.tsx`.
- **Orders pages**: `apps/web/app/orders/page.tsx`, `apps/web/app/orders/[id]/page.tsx`.
- **API clients**: `apps/web/lib/api/index.ts`, `apps/web/lib/api/order.ts`, `apps/web/lib/api/payment.ts`, `apps/web/lib/api/auth.ts`, `apps/web/lib/api/analytics.ts`.
- **Auth state**: `apps/web/lib/contexts/auth-context.tsx` (JWT stored in `localStorage` under `vendly_token`), `apps/web/lib/contexts/auth-modal-context.tsx`, `apps/web/components/auth/AuthModal.tsx`, `apps/web/components/auth/ProtectedRoute.tsx`.
- **Phone helper (web)**: `apps/web/lib/utils/phone.ts`.

### Auth, Orders, Payments, Escrow & SMS (API)

- **Auth module**: `apps/api/src/auth/auth.module.ts`, `auth.controller.ts`, `auth.service.ts`, `guards/jwt-auth.guard.ts`, `strategies/jwt.strategy.ts`, `phone.util.ts`, `arkesel.client.ts`.
- **Orders module**: `apps/api/src/order/order.module.ts`, `order.controller.ts`, `order.service.ts`, `dto/create-order.dto.ts`, `admin-order.controller.ts`, `admin-order.service.ts`.
- **Payments module**: `apps/api/src/payments/payments.module.ts`, `payments.controller.ts`, `payments.service.ts`, `payments.repository.ts`, `paystack-webhook.controller.ts`, `config/paystack.config.ts`, `dto/initialize-payment.dto.ts`.
- **Notifications & Events**: `apps/api/src/notification/notification.service.ts`, `apps/api/src/events/order-events.service.ts`, `apps/api/src/email/email.service.ts`, `apps/api/src/audit/audit-log.service.ts`.
- **Schema & Migrations**: `apps/api/prisma/schema.prisma`, SQL migration files in `apps/api/prisma/migrations/*.sql` (raw SQL convention, e.g. `20261204_shop_open_close.sql`).

---

## 3. Where the Sign-In Wall Is Enforced

1. **Web Cart Page (`apps/web/app/cart/page.tsx`, lines 371–383)**:
   `handleCheckoutClick(group)` checks `if (!token)` and opens the login modal (`openLogin(...)`) instead of navigating to `/cart/checkout?store=...`.
2. **Web Checkout Page (`apps/web/app/cart/checkout/page.tsx`, line 352)**:
   `submitOrder()` begins with `if (!token || !group) return;` — even if navigated directly to `/cart/checkout`, an unauthenticated user cannot submit.
3. **API Order Controller (`apps/api/src/order/order.controller.ts`, line 21)**:
   Class-level `@UseGuards(JwtAuthGuard)` protects all `/orders/*` endpoints (`POST /orders`, `GET /orders/:id`, `POST /orders/:id/confirm-delivery`, `POST /orders/:id/return`, etc.).
4. **API Payments Controller (`apps/api/src/payments/payments.controller.ts`, lines 30 & 37)**:
   `POST /payments/initialize` and `GET /payments/verify/:reference` require `@UseGuards(JwtAuthGuard)`.
5. **Database Constraint (`apps/api/prisma/schema.prisma`, line 237)**:
   `Order.buyer_id` is currently non-nullable (`String @db.Uuid`) with a foreign key to `users.id`. `ReturnRequest.buyer_id` is also non-nullable (`String @db.Uuid`). `User.email` is non-nullable `@unique`, and `User.phone_e164` is nullable without a `@unique` constraint.

---

## 4. Current Schema (Key Tables)

| Table (`@@map`)                                                                            | Key Columns Today                                                                                                                                                                                                                                                                                              | Gaps for Guest Checkout                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users` (`User`)                                                                           | `id` (uuid), `full_name`, `email` (NOT NULL `@unique`), `password_hash?`, `school` (NOT NULL), `phone_e164?` (NOT unique), `phone_verified_at?`, `role`, `is_verified`, `sms_code_hash?`, `sms_code_expires_at?`                                                                                               | Needs `email` nullable, `phone_e164` unique nullable (partial unique index / unique constraint).                                                                                                                                                                                                                                                                                                       |
| `orders` (`Order`)                                                                         | `id` (uuid), `buyer_id` (uuid NOT NULL FK→users), `total_amount` (Decimal 10,2), `delivery_fee`, `status` (String: `AWAITING_PAYMENT`, `PENDING`, `PAID`, `DELIVERED`, `COMPLETED`, `CANCELLED`, `REFUNDED`), `customer_name?`, `customer_phone?`, `delivery_location?`, `delivery_method?`, `delivery_notes?` | Needs `buyer_id` (user_id) nullable, `contact_phone_e164`, `wallet_phone_e164`, `guest_token_hash`, `idempotency_key` (unique), `parent_order_id?` / `payment_group_id?` (for multi-seller sub-orders), `expires_at?`. Indexes on `contact_phone_e164` and `guest_token_hash`.                                                                                                                         |
| `order_items` (`OrderItem`)                                                                | `id`, `order_id`, `product_id?`, `seller_id?`, `product_title?`, `variant_id?`, `quantity`, `price`                                                                                                                                                                                                            | Already stores `seller_id` per item.                                                                                                                                                                                                                                                                                                                                                                   |
| `transactions` (`Transaction`)                                                             | `id`, `order_id` (`@unique`), `reference` (`@unique`), `amount`, `status` (`PENDING`, `SUCCESS`, `FAILED`, `REFUNDED`), `provider` (`PAYSTACK`), `provider_ref?`, `metadata` (Json), `payout_status`                                                                                                           | Used by existing escrow/ledger/payouts/refunds. We will also add a dedicated `payments` table (or link `payments` ↔ `transactions`/`orders`) with `provider`, `provider_ref` unique, `network` (`mtn\|vod\|atl`), `state` (`created\|awaiting_approval\|awaiting_otp\|paid\|failed\|expired\|cancelled`), `failure_code`, `expires_at`, `payment_token_hash`, plus `stock_holds` and `otp_challenges`. |
| `payouts`, `payment_ledger_entries`, `vendor_balance_snapshots`, `refunds`, `payment_logs` | Full escrow ledger, vendor balance snapshots (`pending_balance`, `available_balance`, `total_earned`, `total_withdrawn`), refunds table, webhook dedupe via `payment_logs.event_id` (`@unique`).                                                                                                               | Works seamlessly for guest orders because none of these tables reference `buyer_id` — they reference `order_id`, `transaction_id`, and `seller_id`!                                                                                                                                                                                                                                                    |

---

## 5. Existing Paystack Integration & Webhook

- **Config**: `apps/api/src/payments/config/paystack.config.ts` reads `PAYSTACK_SECRET_KEY` and `PAYSTACK_BASE_URL` (default `https://api.paystack.co`). `HttpModule` in `PaymentsModule` pre-configures `Authorization: Bearer <secretKey>` and `baseURL`.
- **Current flow (Hosted/Inline Redirect)**:
  - `POST /orders` creates an `Order` (`status: 'AWAITING_PAYMENT'`) and `Transaction` (`reference: 'ORD_<orderId>_<ts>'`, `status: 'PENDING'`), then calls `POST /transaction/initialize` and returns `authorization_url` + `access_code`.
  - No direct `POST /charge` (Mobile Money) or `POST /charge/submit_otp` exists yet.
  - Stock is **not** reserved at checkout for Paystack orders — it is deducted only in `PaymentsRepository.finalizeOrderInventory(orderId)` upon payment confirmation.
- **Webhook Endpoint**: `POST /webhooks/paystack` (`apps/api/src/payments/paystack-webhook.controller.ts` → `PaymentsService.handleWebhook()`):
  - Verifies `x-paystack-signature` using HMAC-SHA512 over `req.rawBody` with `crypto.timingSafeEqual`.
  - Deduplicates atomically using `payment_logs.event_id` unique constraint (`P2002` returns `{ received: true, duplicate: true }`).
  - Handles `charge.success`, `charge.failed`, `transfer.success`, `transfer.failed`, `refund.processed`, `refund.failed`.
  - **Gap noted**: `processChargeSuccess` currently checks amount for promotion payments, but does **not** yet validate `amount` and `currency` against the order's `Transaction` before settling! We must add strict amount + currency (`GHS`) verification in T3.1.
- **Refund API**: `PaymentsService.refundTransaction()` already calls `POST /refund` on Paystack, creates a `Refund` record, cancels pending payouts, restores inventory, and posts ledger reversals.

---

## 6. How Escrow Is Created & Released

1. **Creation (on payment confirmation)**:
   `PaymentsService.settlePaidOrder(orderId, transactionId, paystackTxnId, reference)`:
   - Marks `Transaction.status = 'SUCCESS'` and `provider_ref`.
   - Calls `PaymentsRepository.finalizeOrderInventory(orderId)` (deducts stock and transitions `Order.status` from `AWAITING_PAYMENT` → `PAID`).
   - Calls `PaymentsService.createOrderSettlementRecords(transactionId, reference)`:
     - Calculates platform fee (`PLATFORM_FEE_PERCENT`, default `4%`): `net = gross - fee`.
     - Writes `CREDIT` (`LEDGER_ORDER_CREDIT_<ref>`, `source_type: 'ORDER'`) and `DEBIT` (`LEDGER_FEE_<ref>`, `source_type: 'FEE'`) to `payment_ledger_entries`.
     - Increments `VendorBalanceSnapshot.pending_balance += net` and `total_earned += gross` (escrow hold!).
   - Fires emails, in-app notifications, seller SMS alerts, SSE `order.paid` event, and low-stock alerts.
   - **Note**: `createOrderSettlementRecords` currently looks up a single seller via `findSellerByOrder(orderId)`. With multi-seller guest checkout, creating per-seller sub-orders (each with its own `Order` + `Transaction`) guarantees every seller gets the exact same single-seller escrow, payout, and dispute pipeline without branching!
2. **Release**:
   - **Buyer confirms delivery**: `OrderService.confirmDeliveryByBuyer()` sets `Order.status = 'COMPLETED'` and calls `PaymentsService.releaseEscrowForOrder(orderId)`.
   - **Auto-release cron**: `OrderService.sweepMaturedEscrowOrders()` (`@Cron(CronExpression.EVERY_HOUR)` and `POST /cron/escrow/release`) finds `DELIVERED` orders older than `escrow_release_days` (default 3 days) with no open `ReturnRequest`, calls `releaseEscrowForOrder(order.id)`, and sets `Order.status = 'COMPLETED'`.
   - `releaseEscrowForOrder()` moves `net` from `pending_balance` → `available_balance`, creates a `Payout` (`AUTO` if seller has `paystack_subaccount_code` + bank details, else `MANUAL`), and initiates Paystack `POST /transfer`.
   - Notice: **None of the escrow creation/release logic depends on `buyer_id != null`**. Guest orders will flow through the exact same `settlePaidOrder` and `releaseEscrowForOrder` functions.

---

## 7. Existing SMS Provider & Phone Utilities

- **Primary SMS Provider**: **Arkesel** (`apps/api/src/auth/arkesel.client.ts`, `SmsClient`).
  - Endpoint: `POST https://sms.arkesel.com/api/v2/sms/send` (`?sandbox=true` when `ARKESEL_SANDBOX="true"`).
  - Env vars: `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID` (default `"Verndly"`), `ARKESEL_SANDBOX`.
  - Already used for 2FA SMS, seller order alerts, and admin SMS broadcasts.
  - No fallback provider or retry/backoff yet — T4.1 will wrap Arkesel as primary adapter + Hubtel/mNotify (configurable HTTP adapter) as fallback behind a provider-agnostic interface.
- **Phone Utilities**:
  - API: `apps/api/src/auth/phone.util.ts` (`parseGhanaPhone` via `libphonenumber-js`) and `normalizeGhanaSmsNumber` in `arkesel.client.ts`.
  - Web: `apps/web/lib/utils/phone.ts` (`sanitizePhoneNumber`, `validatePhoneNumber`).
  - Neither currently exports `normalizeGhPhone()` with typed errors or `detectNetworkDefault()` for Ghana prefixes (`mtn | vod | atl`). T1.2 will create a shared utility used by both web and API.
