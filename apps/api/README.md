# Verndly API

The core backend service for the Verndly platform, built with NestJS (v11) and Prisma (v7). Admin operations, Verndly AI services, the 14×72 sized catalog engine, multi-channel importers, Paystack escrow/payouts, and SMS/email communications are built directly into this API.

## Getting Started

### Prerequisites

- Node.js (v20+)
- pnpm (v9+)
- PostgreSQL
- Redis (optional, falls back to in-memory)
- Cloudinary Account
- Resend API Key
- Arkesel API Key (SMS 2FA, all-seller order alerts, admin SMS center)
- Paystack Account
- Gemini API Key (`GEMINI_API_KEY` — enables Verndly AI features)

### Installation

1. **Dependencies**: Run from the root of the monorepo:
   ```bash
   pnpm install
   ```
2. **Environment Setup**:
   ```bash
   cd apps/api
   cp .env.example .env
   ```
   Update the variables with your credentials (`GEMINI_API_KEY`, `GEMINI_MODEL`, `PAYSTACK_SECRET_KEY`, `ARKESEL_API_KEY`, `RESEND_API_KEY`, `LOOPS_API_KEY`, `SENTRY_DSN`, etc.).
3. **Database Migration**:
   From the monorepo root:
   ```bash
   pnpm --filter @vendly/api exec prisma generate
   pnpm --filter @vendly/api exec prisma migrate dev
   ```

## Available Scripts

Run these from the monorepo root using Turborepo filters:

- `pnpm --filter @vendly/api dev`: Starts the development server with watch mode (port 1000).
- `pnpm --filter @vendly/api build`: Generates Prisma Client and compiles the production bundle (`nest build`).
- `pnpm --filter @vendly/api test`: Runs Jest unit tests (AI, catalog rules, website importer, WhatsApp catalog, order/product guards, etc.).
- `pnpm --filter @vendly/api lint`: Checks for ESLint errors.

## Core Modules (24 Registered Modules)

- **AI (`src/ai/`)**: **Verndly AI** backed by Google's Gemini API (`GeminiService`, `BuyerSearchService`). Supports multi-turn conversational buyer search (`POST /ai/buyer-search` with `fast` Flash-Lite mode, 5-minute category & LRU query-plan caches, and deterministic fallback), single & bulk photo-to-listing analysis, listing copy polish, Pro share card copy (`POST /ai/card-copy`), storefront setup drafting, AI onboarding assistant (`POST /ai/onboarding-assistant`), and WhatsApp catalog screenshot parsing with normalized `image_box_2d` photo bounding boxes.
- **Category & Catalog Engine (`src/category/`)**: Canonical 14-department × 72-subcategory hierarchy (`catalog-data.ts`, `catalog-rules.ts`, `catalog-apply.ts`) serving `GET /categories/tree` and `GET /categories/:id/schema` with category-driven size/colour requirements and dynamic specs.
- **Product & Brand (`src/product/`, `src/brand/`)**: Product listings CRUD, active-order deletion guards (`product-order-guard.ts`), SKU/size/colour variants, Cloudinary media uploads/mirroring, bulk CSV import, **Website Importer** (`website-import.service.ts`), **WhatsApp Catalog Importer** (`whatsapp-catalog.service.ts`), and semantic category matching (`category-matcher.ts`).
- **Auth & Onboarding (`src/auth/`, `src/onboarding/`)**: JWT authentication, Google OAuth, 2FA (TOTP + SMS via Arkesel), role management, seller verification submission, account lifecycle (`account-lifecycle.service.ts`), 10-digit Ghana phone normalization, and store coordinate onboarding.
- **Store, Analytics & Subscription (`src/store/`, `src/analytics/`, `src/subscription/`)**: Storefront profile management, Places search/reverse geocoding, store delivery reach & distance calculation (`common/delivery-distance.ts`), OTP-verified payout detail updates, Pro rankings, and automatic **30-day complimentary Pro** grant upon seller approval.
- **Order & Payments (`src/order/`, `src/payments/`)**: Checkout creation (unverified-seller gating, seller self-purchase guard, required size/colour variant validation, distance delivery pricing), Paystack custodial escrow & double-entry ledger, 3-day escrow inspection window, `ESCROW_PAID` released state, hourly escrow release cron (`POST /cron/escrow/release`), return escalation & refund confirmation, and Paystack Transfers API payouts.
- **Review & Seller Experience (`src/review/`)**: Verified-purchase product & store reviews with seller replies and flagging, plus moderated Seller Experience Reviews (`/seller-experience`).
- **Report (`src/report/`)**: Buyer safety reporting for products and stores (`/reports`, `/admin/reports`).
- **Notification, Email, SMS, Loops & Events**: Resend transactional & admin broadcast emails (`/admin/email`), Arkesel order SMS notifications for all sellers and Admin SMS Center (`/admin/sms`), Admin Notifications with archive/save & broadcast (`/admin/notifications`), and Loops.so audience automations.
- **Audit & Common (`src/audit/`, `src/common/`)**: Append-only audit logs (`GET /audit-logs`), `CloudinaryService`, delivery distance math, API response interceptors, and global exception filters.

## Security & Hardening

### Paystack Webhook Hardening (`/webhooks/paystack`)

- Refuses any request without a raw body — JSON re-serialization breaks Paystack's HMAC signature.
- Verifies `x-paystack-signature` with `crypto.timingSafeEqual` against HMAC-SHA512 of the raw body.
- Atomically deduplicates on `payment_logs.event_id` (unique constraint) so retries never double-credit or double-deduct stock.

### Website & WhatsApp Importer Hardening

- `validatePublicWebsiteUrl` enforces public HTTPS hosts and blocks localhost, loopback, link-local metadata endpoints (`169.254.169.254`), and private RFC-1918 networks.
- `GET /products/website-import/image-proxy` requires `SELLER`/`ADMIN` JWT auth, validates target URLs, and sniffs binary magic bytes (`JPEG`, `PNG`, `GIF`, `WebP`, `AVIF`).
- `WhatsAppCatalogService` restricts link imports strictly to official WhatsApp hosts (`wa.me`, `whatsapp.com`, `api.whatsapp.com`, `catalog.whatsapp.com`).

### Seller Guards & Order SMS

- Unverified sellers can finish storefront setup and list products while incoming orders stay gated (`can_receive_orders`) until identity verification is approved.
- `OrderService.createOrder` rejects seller self-purchases with `403 Forbidden`.
- Order SMS notifications via Arkesel are enabled for all verified sellers when new orders are paid.

### Sentry Error Monitoring

`@sentry/nestjs` initializes from `src/sentry/instrument.ts` as the first line of `src/main.ts`:

- **Disabled by default**: set `SENTRY_DSN` to enable.
- **Filtered**: 4xx HTTP responses are dropped (`beforeSend`); only 5xx and uncaught exceptions are reported.

## Database Schema & Prisma

The schema (`prisma/schema.prisma`) models 25+ tables (`User`, `SellerProfile`, `Category`, `Product`, `ProductVariant`, `Order`, `OrderItem`, `Transaction`, `PaymentLedgerEntry`, `Payout`, `Review`, `SellerExperienceReview`, `ReturnRequest`, `BuyerReport`, `AdminApproval`, `Notification`, `AuditLog`, etc.). Startup migrations are applied automatically before the API serves requests.

```bash
pnpm --filter @vendly/api exec prisma migrate dev --name <migration_name>
```

## Docker Deployment

The API includes a multi-stage Dockerfile (Node 20 Alpine) running as a non-root user (`appuser`). It applies pending migrations on startup and exposes port 1000.

For detailed endpoint documentation, see the [API Reference](../../API_REFERENCE.md).
