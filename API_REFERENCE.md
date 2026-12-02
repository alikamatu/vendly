# Verndly API Reference

This document provides a comprehensive overview of the Verndly REST API endpoints (`apps/api`).

## Base URL

All API requests are made to the configured API base URL (default: `http://localhost:1000`).

## Authentication

Protected routes require a JWT bearer token:

- **Header**: `Authorization: Bearer <token>`
- **Roles**: `USER`, `SELLER`, `ADMIN`

## Rate Limiting

Global rate limiting is enforced via `@nestjs/throttler` (default: 10 requests per 60 seconds). Specific routes override this limit (e.g., `/ai/buyer-search`: 20/min, login: 10/min, password reset/recovery: 2 per 5 min).

## Response Format

All successful JSON responses are wrapped by `ApiResponseInterceptor` in a standard envelope (binary streams such as `/products/website-import/image-proxy` write directly to the response):

```json
{
  "data": { ... },
  "meta": { ... }
}
```

---

## Endpoints by Module

### Verndly AI (`/ai`)

| Method | Path                         | Auth Required   | Description                                                                                                                                                                                                     |
| ------ | ---------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/ai/buyer-search`           | No (20 req/min) | Natural-language & multi-turn conversational buyer shopping search (`{ query, history?, limit }`). Uses fast Flash-Lite mode + 5-min LRU cache + deterministic fallback and returns matched products + summary. |
| GET    | `/ai/status`                 | SELLER/ADMIN    | Check Verndly AI configuration status and active model.                                                                                                                                                         |
| POST   | `/ai/analyze-bulk-photos`    | SELLER/ADMIN    | Multipart upload (`images`, max 20 files, 8 MB each). Groups photos into distinct products and drafts titles, descriptions, categories, subcategories, tags, and suggested GH₵ prices.                          |
| POST   | `/ai/analyze-product-photos` | SELLER/ADMIN    | Multipart upload (`images`, max 3 angles, 8 MB each). Drafts a complete single product listing from photos.                                                                                                     |
| POST   | `/ai/polish-listing`         | SELLER/ADMIN    | Polishes product title, description, category, tags, and returns actionable improvement notes.                                                                                                                  |
| POST   | `/ai/card-copy`              | SELLER/ADMIN    | Generates concise social share-card copy for a product listing.                                                                                                                                                 |
| POST   | `/ai/draft-storefront`       | SELLER/ADMIN    | Drafts seller bio, delivery policies, operating hours, service area, and average delivery time.                                                                                                                 |
| POST   | `/ai/onboarding-assistant`   | JWT             | Conversational Verndly AI assistant helping new sellers complete store setup and onboarding fields.                                                                                                             |

### Categories & Catalog Schemas (`/categories` & `/admin/categories`)

| Method | Path                     | Auth Required | Description                                                                                                            |
| ------ | ------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| GET    | `/categories`            | No            | List all canonical parent categories (14 departments, cached).                                                         |
| GET    | `/categories/tree`       | No            | Full 14-department × 72-subcategory hierarchy with metadata.                                                           |
| GET    | `/categories/:id/schema` | No            | Dynamic category specification schema (`fields`) and required size/colour variant rules (`catalog-rules.ts`).          |
| GET    | `/categories/:id`        | No            | Fetch single category details by ID or slug.                                                                           |
| GET    | `/admin/categories`      | ADMIN         | List, inspect (`:id`), create (`POST`), update (`PUT :id`), and delete (`DELETE :id`) categories in the admin console. |

### Website Product Import (`/products/website-import`)

| Method | Path                                   | Auth Required | Description                                                                                                                                                                                                                                                                       |
| ------ | -------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/products/website-import/preview`     | SELLER/ADMIN  | Extracts preview product listings from a store URL or product link(s) (`{ url, mode?: 'auto' \| 'single' \| 'catalog' }`). Supports Shopify, WooCommerce, JSON-LD storefronts, `__NEXT_DATA__`, Next.js/React SPA REST APIs, and Verndly AI DOM fallback, with semantic matching. |
| GET    | `/products/website-import/image-proxy` | SELLER/ADMIN  | Authenticated SSRF-safe preview image proxy (`?url=<https-url>`). Sniffs raster magic bytes (`JPEG`/`PNG`/`GIF`/`WebP`/`AVIF`) so preview thumbnails load cleanly despite CSP or merchant `Referer` hotlink blocks.                                                               |
| POST   | `/products/website-import/commit`      | SELLER/ADMIN  | Imports selected preview items into the seller's store (`{ items }`) and permanently mirrors up to 3 remote images per product to Cloudinary.                                                                                                                                     |

### WhatsApp Catalog Import (`/products/whatsapp-import`)

| Method | Path                                            | Auth Required | Description                                                                                                                                                                                                                                                                                   |
| ------ | ----------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/products/whatsapp-import/preview-links`       | SELLER/ADMIN  | Extracts product previews from WhatsApp catalog/product links (`wa.me/p/...`, `wa.me/c/...`, `whatsapp.com/product/...`) or Ghana/international phone numbers (`{ input }`). Uses link-preview user agents, entity decoding, currency-anchored price parsing, and semantic category matching. |
| POST   | `/products/whatsapp-import/preview-screenshots` | SELLER/ADMIN  | Multipart upload (`images`, max 10 screenshots, 8 MB each). Verndly AI extracts deduplicated catalog items with `source_screenshot_index` and normalized `[ymin, xmin, ymax, xmax]` (`0..1000`) `image_box_2d` photo bounding boxes for automatic client-side cropping.                       |
| POST   | `/products/whatsapp-import/preview-csv`         | SELLER/ADMIN  | Multipart upload (`file`, max 10 MB). Parses Meta Commerce Manager / WhatsApp catalog CSV exports.                                                                                                                                                                                            |
| POST   | `/products/whatsapp-import/preview-meta`        | SELLER/ADMIN  | Fetches products directly from Meta Commerce Graph API v21.0 (`{ catalogId, accessToken }`). Token is used once and never persisted.                                                                                                                                                          |
| POST   | `/products/whatsapp-import/commit`              | SELLER/ADMIN  | Batch-imports selected products (`{ items }`, max 100), mirrors remote images into Cloudinary, and records `product.whatsapp_import` audit logs.                                                                                                                                              |

### Auth, Account Lifecycle & Security (`/auth`)

| Method | Path                          | Auth Required | Description                                                                             |
| ------ | ----------------------------- | ------------- | --------------------------------------------------------------------------------------- |
| POST   | `/auth/register`              | No            | Register a new user (10-digit Ghana phone normalization).                               |
| POST   | `/auth/login`                 | No            | Login (returns temporary challenge token if 2FA is enabled).                            |
| GET    | `/auth/me`                    | JWT           | Get current user profile and seller status.                                             |
| POST   | `/auth/verify-email`          | No            | Verify email address.                                                                   |
| POST   | `/auth/resend-verification`   | No            | Resend email verification code.                                                         |
| POST   | `/auth/find-account`          | No            | Account recovery start.                                                                 |
| GET    | `/auth/oauth/google/start`    | No            | Initiate Google OAuth flow.                                                             |
| GET    | `/auth/oauth/google/callback` | No            | Google OAuth callback handler.                                                          |
| POST   | `/auth/forgot-password`       | No            | Request password reset email.                                                           |
| POST   | `/auth/reset-password`        | No            | Reset password with token.                                                              |
| POST   | `/auth/submit-verification`   | JWT           | Submit seller verification documents (triggers admin Resend email + Arkesel SMS alert). |
| GET    | `/auth/approval-status`       | JWT           | Check seller verification approval status.                                              |
| POST   | `/auth/logout`                | JWT           | Logout and blacklist token.                                                             |
| PATCH  | `/auth/profile`               | JWT           | Update user profile.                                                                    |
| GET    | `/auth/export-data`           | JWT           | Export all user data (GDPR).                                                            |
| DELETE | `/auth/account`               | JWT           | Request account deactivation / deletion via `AccountLifecycleService`.                  |

#### 2FA Routes

| Method | Path                                | Auth Required | Description                          |
| ------ | ----------------------------------- | ------------- | ------------------------------------ |
| GET    | `/auth/2fa/status`                  | JWT           | Check 2FA enablement status.         |
| POST   | `/auth/2fa/setup`                   | JWT           | Setup TOTP (returns QR code secret). |
| POST   | `/auth/2fa/enable`                  | JWT           | Verify and enable TOTP.              |
| POST   | `/auth/2fa/disable`                 | JWT           | Disable 2FA.                         |
| POST   | `/auth/2fa/backup-codes/regenerate` | JWT           | Regenerate backup recovery codes.    |
| POST   | `/auth/2fa/sms/setup`               | JWT           | Setup SMS 2FA.                       |
| POST   | `/auth/2fa/sms/enable`              | JWT           | Verify and enable SMS 2FA.           |
| POST   | `/auth/2fa/sms/resend`              | No            | Resend SMS OTP.                      |

### Store, Delivery Reach & Payout Verification (`/stores`)

| Method | Path                                          | Auth Required | Description                                                                                  |
| ------ | --------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------- |
| POST   | `/stores`                                     | JWT / SELLER  | Create a store profile (can finish setup before approval; orders stay gated until verified). |
| PATCH  | `/stores`                                     | SELLER        | Update store details, store coordinates, fulfillment modes, and distance delivery pricing.   |
| POST   | `/stores/payout-details/request-verification` | SELLER        | Request OTP verification code before changing payout bank/MoMo details.                      |
| POST   | `/stores/payout-details/confirm`              | SELLER        | Confirm and persist updated seller payout details using OTP code.                            |
| GET    | `/stores/stats`                               | SELLER        | Get store performance statistics.                                                            |
| GET    | `/stores/places/search`                       | JWT           | Search Ghana place names/addresses for store coordinate setup.                               |
| GET    | `/stores/places/reverse`                      | JWT           | Reverse-geocode latitude/longitude to a store or delivery address.                           |
| GET    | `/stores/link/:link/delivery-reach`           | No            | Calculate delivery availability & distance-based fee from the store's pinned coordinates.    |
| GET    | `/stores/link/:link`                          | No            | Get public store profile by URL slug.                                                        |
| GET    | `/stores/top-pro`                             | No            | Get top Pro vendors (cached).                                                                |
| GET    | `/stores`                                     | No            | List and filter all public stores.                                                           |

### Product (`/products`)

| Method | Path                      | Auth Required | Description                                                                                    |
| ------ | ------------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| POST   | `/products`               | SELLER        | Create a new product listing with category attributes and size/colour variants.                |
| POST   | `/products/bulk-import`   | SELLER        | Upload CSV for bulk product creation.                                                          |
| GET    | `/products/categories`    | No            | List all categories (cached).                                                                  |
| GET    | `/products/search`        | No            | Search products by query.                                                                      |
| GET    | `/products`               | No            | List and filter public in-stock products (supports category, subcategory, brand, price, sort). |
| GET    | `/products/recent`        | No            | Get recently added products.                                                                   |
| GET    | `/products/:id`           | No            | Get product details by ID or slug (404 for unapproved/hidden items publicly).                  |
| GET    | `/products/store/:link`   | No            | Get all public products for a specific store.                                                  |
| GET    | `/products/seller/me`     | SELLER        | Get all products owned by current seller.                                                      |
| PUT    | `/products/:id`           | SELLER        | Update a product listing and its variants.                                                     |
| POST   | `/products/:id/duplicate` | SELLER        | Duplicate an existing product.                                                                 |
| DELETE | `/products/:id`           | SELLER        | Delete a product (protected by `product-order-guard.ts` if tied to active orders).             |

#### Promotions & Hot Sales

| Method | Path                                          | Auth Required | Description                            |
| ------ | --------------------------------------------- | ------------- | -------------------------------------- |
| PATCH  | `/products/:id/hot-sales`                     | SELLER        | Toggle hot sales status.               |
| POST   | `/products/:id/hot-sales/initialize-payment`  | SELLER        | Initialize payment to feature product. |
| GET    | `/products/hot-sales/verify`                  | SELLER        | Verify hot sales payment.              |
| POST   | `/products/:id/promotions/initialize-payment` | SELLER        | Initialize general promotion payment.  |
| GET    | `/products/promotions/verify`                 | SELLER        | Verify promotion payment.              |
| GET    | `/products/promotions/history`                | SELLER        | View promotion payment history.        |

### Order & 3-Day Escrow (`/orders`)

| Method | Path                                | Auth Required  | Description                                                                                                                               |
| ------ | ----------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/orders`                           | JWT            | Create an order with required size/colour variant & fulfillment/distance delivery fee. Blocks unverified stores and seller self-purchase. |
| GET    | `/orders/buyer`                     | JWT            | Get current user's order history.                                                                                                         |
| GET    | `/orders/buyer/:id`                 | JWT            | Get buyer's specific order details.                                                                                                       |
| GET    | `/orders/seller`                    | SELLER         | Get orders placed at current seller's store.                                                                                              |
| GET    | `/orders/verify/payment`            | JWT            | Verify an order payment.                                                                                                                  |
| GET    | `/orders/:id`                       | JWT            | Get general order details.                                                                                                                |
| POST   | `/orders/:id/status`                | SELLER/ADMIN   | Update order fulfillment status (triggers buyer email/in-app updates).                                                                    |
| POST   | `/orders/:id/payment-status`        | ADMIN/SELLER   | Update order payment status (e.g. cash-on-delivery confirmation or `ESCROW_PAID` state handling).                                         |
| POST   | `/orders/:id/retry-payment`         | JWT            | Retry payment for an unpaid/failed order.                                                                                                 |
| POST   | `/orders/:id/cancel`                | JWT            | Cancel an order.                                                                                                                          |
| POST   | `/orders/:id/confirm-delivery`      | JWT            | Buyer confirms delivery & satisfactory inspection, immediately completing the order and releasing escrow (`ESCROW_PAID`).                 |
| POST   | `/orders/:id/return`                | JWT            | Submit a return request within the 3-day buyer inspection window.                                                                         |
| POST   | `/orders/:id/return/status`         | SELLER/ADMIN   | Update return request status.                                                                                                             |
| POST   | `/orders/:id/return/escalate`       | JWT            | Escalate an unresolved return claim to Verndly admin arbitration.                                                                         |
| POST   | `/orders/:id/return/confirm-refund` | ADMIN          | Confirm buyer refund completion and update order/escrow ledger state.                                                                     |
| POST   | `/cron/escrow/release`              | `X-Cron-Token` | Sweep `DELIVERED` orders past the 3-day escrow window with no open return claim, mark `ESCROW_PAID`, and release seller payouts.          |

### Reviews & Seller Experience (`/reviews` & `/seller-experience`)

| Method | Path                          | Auth Required | Description                                                                  |
| ------ | ----------------------------- | ------------- | ---------------------------------------------------------------------------- |
| GET    | `/reviews/product/:productId` | No            | List verified-purchase reviews for a product (`summary` at `.../summary`).   |
| GET    | `/reviews/store/:storeLink`   | No            | List verified-purchase reviews for a store (`summary` at `.../summary`).     |
| GET    | `/reviews/me/eligible`        | JWT           | List delivered orders eligible for a buyer review.                           |
| GET    | `/reviews/me/written`         | JWT           | List reviews written by the current user.                                    |
| POST   | `/reviews`                    | JWT           | Submit a verified-purchase review (`PATCH :id`, `DELETE :id` supported).     |
| POST   | `/reviews/:id/reply`          | SELLER        | Post or delete (`DELETE :id/reply`) a seller reply on a review.              |
| POST   | `/reviews/:id/flag`           | JWT           | Flag a review for admin moderation.                                          |
| GET    | `/seller-experience/public`   | No            | Fetch admin-approved Seller Experience Reviews displayed on the homepage.    |
| GET    | `/seller-experience/prompt`   | SELLER        | Check whether the current seller is eligible to submit an experience review. |
| POST   | `/seller-experience`          | SELLER        | Submit (or `POST /seller-experience/dismiss`) a seller experience review.    |
| GET    | `/admin/seller-experience`    | ADMIN         | List and approve/hide (`PATCH :id`) seller experience reviews.               |

### Buyer Safety Reports (`/reports` & `/admin/reports`)

| Method | Path                         | Auth Required | Description                                         |
| ------ | ---------------------------- | ------------- | --------------------------------------------------- |
| POST   | `/reports`                   | JWT           | Submit a product or store safety report.            |
| GET    | `/reports/mine`              | JWT           | View reports submitted by the authenticated user.   |
| GET    | `/admin/reports`             | ADMIN         | List all buyer reports (`GET :id` for full detail). |
| PATCH  | `/admin/reports/:id/resolve` | ADMIN         | Resolve or dismiss a report with moderation notes.  |

### Notifications, Admin SMS & Admin Email

| Method | Path                   | Auth Required | Description                                                                                                                                      |
| ------ | ---------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/notifications`       | JWT           | List current user notifications (`GET unread-count`, `PATCH read-all`, `PATCH :id/read`, `DELETE :id`).                                          |
| GET    | `/admin/notifications` | ADMIN         | List admin notifications with `GET stats`, `PATCH read-all`, `PATCH :id` (archive/save/read), `DELETE :id`, `POST broadcast`, and `POST direct`. |
| GET    | `/admin/sms/status`    | ADMIN         | Check Arkesel SMS status, fetch `GET recipients`, send `POST send`, and view `GET history`.                                                      |
| GET    | `/admin/email/status`  | ADMIN         | Check Resend email status, send broadcast/direct `POST send`, and view `GET history`.                                                            |

### Payment (`/payments`)

| Method | Path                                   | Auth Required | Description                                   |
| ------ | -------------------------------------- | ------------- | --------------------------------------------- |
| GET    | `/payments/status`                     | No            | Payment gateway health check.                 |
| POST   | `/payments/initialize`                 | JWT           | Initialize a Paystack transaction.            |
| GET    | `/payments/verify/:reference`          | JWT           | Verify transaction via reference.             |
| GET    | `/payments/transactions`               | SELLER/ADMIN  | List user's transactions.                     |
| GET    | `/payments/transactions/:id`           | SELLER/ADMIN  | Transaction details.                          |
| POST   | `/payments/transactions/:id/reconcile` | ADMIN         | Reconcile a problematic transaction.          |
| GET    | `/payments/payouts`                    | SELLER/ADMIN  | List vendor payouts.                          |
| POST   | `/payments/payouts/run`                | ADMIN         | Trigger manual payout run.                    |
| POST   | `/payments/payouts/:id/retry`          | SELLER/ADMIN  | Retry a failed/pending payout (audit-logged). |
| GET    | `/payments/history`                    | SELLER/ADMIN  | Unified payment history log.                  |

### Admin Operations (`/admin`) — _Requires ADMIN Role_

| Method | Path                  | Description                                                                                                |
| ------ | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| GET    | `/admin/overview`     | Global platform metrics.                                                                                   |
| GET    | `/admin/stats`        | Detailed statistics.                                                                                       |
| GET    | `/admin/transactions` | List all payment transactions.                                                                             |
| GET    | `/admin/approvals`    | List pending seller verifications (`GET :id` for details).                                                 |
| PATCH  | `/admin/approve/:id`  | Approve or reject a seller application (approval grants 30 days complimentary Pro).                        |
| GET    | `/admin/users`        | List all users (`GET :id`, `PATCH :id/role`, `toggle-suspension`, `warn`, `delete`, `disable-2fa`, `pro`). |
| GET    | `/admin/returns`      | List and update (`PATCH :id`) return requests.                                                             |
| GET    | `/admin/reviews`      | List and moderate (`PATCH :id/moderate`) product/store reviews.                                            |

### Webhooks (`/webhooks`)

| Method | Path                 | Auth Required  | Description                                                                                                                                                                                                                                     |
| ------ | -------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/webhooks/paystack` | HMAC Signature | Paystack event webhook. Requires raw body; signature is verified with `crypto.timingSafeEqual`; dedupe is atomic on `payment_logs.event_id`. Requests without `data.id` / `data.reference` are rejected so replay protection can't be bypassed. |

### Audit Log (`/audit-logs`)

Append-only record of consequential admin + seller actions. Writes happen server-side only; this API is read-only.

| Method | Path             | Auth Required | Description                                                                                                                                                                                 |
| ------ | ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/audit-logs`    | ADMIN/SELLER  | List audit entries. Admins can filter by any actor; sellers are forced to their own `actor_id`. Query params: `actorId`, `entityType`, `entityId`, `action`, `from`, `to`, `page`, `limit`. |
| GET    | `/audit-logs/me` | Any           | Current user's own actions (paginated).                                                                                                                                                     |

**Actions emitted**: `user.role_change`, `user.suspend`, `user.unsuspend`, `user.warn`, `user.delete`, `approval.approve`, `approval.reject`, `product.create`, `product.update`, `product.delete`, `product.status_change`, `product.feature`, `product.unfeature`, `product.bulk_*`, `product.whatsapp_import`, `order.status_change`, `payout.retry`, `payout.run_queue`.

### Pro Share Card (web app)

| Method | Path                     | Auth Required | Description                                                                                                                     |
| ------ | ------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/cards/product/:id` | No (web app)  | 2160×2700 (4:5) PNG share card. Dark theme, red-500 price, optional seller badge. Cached `s-maxage=3600`. Served by `apps/web`. |
