# Verndly Architecture Overview

This document provides a technical overview of the Verndly platform architecture, covering the data layer, NestJS API modules, Verndly AI & multi-channel product ingestion pipelines, Next.js storefront & admin architecture, Expo mobile app, and external integrations.

## System Design

Verndly is a pnpm + Turborepo monorepo with clear separation of concerns across the PostgreSQL/Prisma data layer, NestJS backend services, and Web, Admin, and Mobile presentation layers.

### 1. Data Layer (Prisma & PostgreSQL)

The Prisma schema (`apps/api/prisma/schema.prisma`) is the source of truth across 25+ models:

- **User ↔ SellerProfile**: 1:1 relationship elevating verified users to sellers with store metadata, slugs, store coordinates, fulfillment modes, distance-based delivery pricing rules, payout details, and complimentary/paid Pro subscriptions.
- **Category & Catalog Schema (`catalog-data.ts`, `catalog-rules.ts`)**: 14 canonical parent departments and 72 subcategories with dynamic category attributes (`fields`) and category-driven size/colour requirements.
- **SellerProfile ↔ Product ↔ ProductVariant**: 1:N listings with dynamic category attributes, Cloudinary media arrays, promotion flags, and SKU/size/colour variants with per-variant stock and pricing.
- **Order ↔ OrderItem**: 1:N order and basket management with seller attribution per order item, fulfillment mode, calculated delivery fee, and escrow status tracking (`ESCROW_HOLD`, `ESCROW_PAID`, `REFUNDED`, etc.).
- **Transaction ↔ PaymentLog ↔ Payout ↔ PaymentLedgerEntry**: Double-entry financial ledger for custodial Paystack escrow, atomic webhook deduplication (`payment_logs.event_id`), and automated/manual seller payouts.
- **Review ↔ ReviewFlag & SellerExperienceReview**: Verified-purchase product/store reviews with seller replies and moderation flags, plus moderated seller experience testimonials surfaced on the homepage.
- **ReturnRequest & BuyerReport**: Return request lifecycle, 48-hour seller review SLA, dispute escalation, and buyer product/store safety reports.
- **AdminApproval & AuditLog**: Seller verification document tracking, review decisions, and append-only audit trails for consequential admin and seller actions.
- **Notification & PlatformSetting**: In-app notifications (with admin archive/save states) and dynamic key-value platform configuration.

### 2. Backend Logic (NestJS — `apps/api`)

The API is organized into **24 feature modules** registered in `src/app.module.ts`:

- **AI Module (`src/ai/`)**: Powers **Verndly AI** via Google's Gemini API (`GeminiService` + `BuyerSearchService`). Features automatic sticky failover across Flash / Flash-Lite models on 503/429/timeout spikes, multi-turn conversational shopping search (`fast` mode with 5-minute category & LRU query-plan caching and deterministic keyword fallback), single & bulk photo-to-listing analysis, listing copy polish, Pro share card copy (`POST /ai/card-copy`), storefront drafting, AI onboarding assistance (`POST /ai/onboarding-assistant`), and WhatsApp catalog screenshot vision parsing with normalized 2D bounding boxes (`image_box_2d`).
- **Product, Category & Brand Modules (`src/product/`, `src/category/`, `src/brand/`)**: Listings CRUD, order-safe product delete/edit guards (`product-order-guard.ts`), 14×72 canonical catalog tree & attribute schemas (`catalog-data.ts`, `catalog-rules.ts`, `catalog-apply.ts`), Cloudinary media uploads/mirroring, SKU/size/colour variants, bulk CSV import, **Website Product Importer** (`website-import.service.ts`), **WhatsApp Catalog Importer** (`whatsapp-catalog.service.ts`), and semantic category matching (`category-matcher.ts`).
- **Auth & Onboarding Modules (`src/auth/`, `src/onboarding/`)**: JWT issuance, Bcrypt hashing, Google OAuth, 2FA (TOTP + SMS via Arkesel), token blacklisting on logout, seller verification submission, account lifecycle management (`account-lifecycle.service.ts`), 10-digit Ghana phone normalization, and store location onboarding.
- **Store, Analytics & Subscription Modules**: Storefront customization, URL slugs, Places search/reverse geocoding, store delivery reach & distance calculation (`common/delivery-distance.ts`), payout detail verification codes, Pro vendor rankings, store metrics, and automatic **30-day complimentary Pro** grant on seller verification approval.
- **Order & Payments Modules (`src/order/`, `src/payments/`)**: Checkout orchestration, unverified-seller order gating, seller self-purchase prevention (`403 Forbidden`), required variant validation, Paystack custodial escrow collection, `ESCROW_PAID` state preservation upon release, hourly matured-escrow release sweep, return escalation & refund confirmation, and Paystack Transfers API payouts.
- **Review, Report & Contact Modules (`src/review/`, `src/report/`, `src/contact/`)**: Verified-purchase product & store reviews, moderated Seller Experience Reviews (`/seller-experience`), and buyer safety reporting (`/reports`, `/admin/reports`).
- **Notification, Email, Loops & Events Modules**: Transactional emails via Resend, audience/product-update automations via Loops.so, order SMS notifications for all sellers via Arkesel, Admin SMS Broadcast Center (`/admin/sms`), Admin Email Broadcast & Preview (`/admin/email`), and Admin Notification archive/save & broadcast controls (`/admin/notifications`).
- **Audit & Observability (`src/audit/`, `src/sentry/`)**: Fire-and-forget audit logging and Sentry 5xx error monitoring (`src/sentry/instrument.ts` loaded before all Nest modules).

**Security Architecture**:

- CORS whitelisting, Helmet headers, strict `class-validator` DTO pipes, global exception filtering, startup SQL migration verification, and standardized `{ data, meta }` responses via `ApiResponseInterceptor`.
- SSRF protection (`validatePublicWebsiteUrl`) blocking localhost, loopback, link-local metadata endpoints, and private RFC-1918 IP ranges across website imports and the authenticated preview image proxy.
- Raster magic-byte sniffing (`JPEG`, `PNG`, `GIF`, `WebP`, `AVIF`) on both `/products/website-import/image-proxy` and `CloudinaryService.uploadImageFromUrl`.
- **Caching Layer**: Redis via `@nestjs/cache-manager` (categories, top Pro stores) with graceful in-memory fallback when `REDIS_URL` is unset or unreachable.
- **Rate Limiting**: Global `@nestjs/throttler` guard with route-specific limits (e.g., `/ai/buyer-search` at 20 req/min, tighter limits on login and password recovery).

### 3. Frontend Architecture (Next.js — `apps/web` & `apps/admin`)

The Web Storefront (`apps/web`) uses Next.js 16+ App Router with Tailwind CSS v4:

- **AI-Native Homepage & Discovery (`/`, `/homepage`)**: Immediate SSR hero (`AiNativeHero`) with 3D radial-shaded `HeroVerndlyOrb` and in-place AI search answers, Mega-Navbar (`NavbarMegaMenu`), Top-Selling Categories, Personalized Recommendations (cookie-consented), Featured Verified Stores, and Checked Seller Experience Reviews.
- **Full-Bleed Product Browser & Sized Variant UX (`/products`, `/product/[id]`)**: Responsive masonry grid (`columns-2` up to `2xl:columns-6`), on-demand filter drawer, `CardVariantChooser` & `ColourSwatches` on cards, required size/colour selection (`VariantPicker`, `VariantChoiceModal`), touch-swipeable mobile galleries, right-sidebar Buy Now drawer (`QuickCheckoutModal`) with geolocation distance delivery pricing, direct Share Product modal (`ShareProductModal`), and ownership guards (`lib/utils/ownership.ts`).
- **Conversational Verndly AI Assistant & Seller Onboarding**: Multi-turn `VerndlyAiAssistant` drawer accessible site-wide, kinetic `VerndlyAiOverlay` for seller AI tools, and `VerndlyAiOnboardingBar` during storefront creation.
- **Admin Dashboard (`apps/admin`)**: Operational UI for seller approvals, order/escrow management (`ESCROW_PAID`, returns, disputes), payment reconciliation, buyer reports, seller experience moderation, SMS Broadcast Center, Email Broadcast & Preview, and Notification Archive/Save.
- **SEO, AEO & Performance Infrastructure**:
  - Dynamic XML sitemap (`/sitemap.xml`), AI-bot-friendly `robots.txt`, `llms.txt` & `llms-full.txt`, Organization/WebSite/Product/Store/FAQ/SellerExperience/ItemList JSON-LD, and retina 4:5 Pro share cards (`/api/cards/product/:id`).
  - Responsive Cloudinary image & video poster delivery (`lib/cloudinary-url.ts`), lazy hover-only video playback with `<track kind="captions">`, slimmed homepage RSC `initialData` serializers (keeping live HTML well under 200 KB), SVG + 32×32 PNG + multi-size ICO favicons, and strict CSP + COOP security headers.

### 4. Mobile Architecture (Expo / React Native — `apps/mobile`)

- **Minimal Web-Aligned UI & 60fps Motion**: Monochrome surfaces matching the web storefront, powered by Reanimated spring primitives (`src/components/motion.tsx`), edge-to-edge `contentFit="cover"` product cards (`expo-image`), and tactile `expo-haptics`.
- **Verndly AI on Mobile**: Shared 3D radial-shaded `VerndlyAiOrb` (`react-native-svg`) + conversational `VerndlyAiSheet` accessible across Home, Explore, and Stores tabs via `AiProvider`.
- **Sized Variant & Catalog Parity**: 14 categories & subcategories, interactive multi-size & colour swatch `VariantSheet` (`src/components/variant-sheet.tsx`, `colour-swatches.tsx`), multi-store cart, Paystack in-app browser checkout, and 2FA authentication.

---

## Core Data Flows

### 1. Verndly AI Buyer Shopping Search

1. **Buyer** enters a natural-language query in `AiNativeHero`, `VerndlyAiAssistant`, `VerndlyAiShopBar`, or mobile `VerndlyAiSheet` (e.g. `"sneakers size 43 under 300 cedis"`).
2. **`BuyerSearchService`** checks its 5-minute LRU query-plan cache; on cache miss it calls `GeminiService.parseBuyerSearchQuery` in `fast` mode (`4.5s` per-model timeout, `5s` total budget) using cached Verndly category names.
3. If the AI model is slow or unavailable, `BuyerSearchService` falls back immediately to deterministic keyword/price/category extraction so search never stalls.
4. Parsed filters execute against PostgreSQL via Prisma and return matched in-stock products from verified stores alongside a concise Verndly AI response.

### 2. Website & WhatsApp Product Import Flows

- **Website (`/products/website-import`)**: `WebsiteImportService` validates public HTTPS URLs (`validatePublicWebsiteUrl`) and cascades through Shopify JSON, WooCommerce Store API, Schema.org JSON-LD, `__NEXT_DATA__`, Next.js/React SPA API discovery, and Verndly AI DOM extraction. `category-matcher.ts` maps items into the canonical 14-department catalog; `RemoteProductThumb` previews via authenticated `image-proxy`, and commit mirrors up to 3 photos per item permanently to Cloudinary.
- **WhatsApp (`/products/whatsapp-import`)**: Supports Verndly AI screenshot extraction with normalized `image_box_2d` client-side `<canvas>` photo cropping, `wa.me/p/...` link previews, Meta Commerce CSV uploads, and Meta Graph API v21.0 sync.

### 3. Ordering, Delivery Pricing & 3-Day Paystack Escrow Flow

1. **Buyer** selects required size/colour variants, chooses Store Pickup or Delivery (distance-priced from the seller's store coordinates using buyer address or device geolocation), and initiates checkout.
2. **Guards**: Backend verifies the store is approved (`can_receive_orders`), rejects seller self-purchase (`403 Forbidden`), and validates stock & variant availability.
3. **Checkout & Webhook**: Paystack collects the payment; `/webhooks/paystack` verifies the raw-body HMAC-SHA512 signature (`crypto.timingSafeEqual`), atomically dedupes on `payment_logs.event_id`, records `Transaction` & `PaymentLedgerEntry`, credits `pending_balance` (escrow hold), deducts stock, and dispatches email + Arkesel SMS alerts to the seller.
4. **3-Day Escrow Inspection & Release (`ESCROW_PAID`)**: Once `DELIVERED`, funds stay in escrow for 3 calendar days (`escrow_release_days = 3`). Release happens immediately on buyer confirmation (`POST /orders/:id/confirm-delivery`) or automatically via the hourly `@Cron` sweep (`OrderService.sweepMaturedEscrowOrders` / `POST /cron/escrow/release`) when no open return claim exists. Released orders remain marked `ESCROW_PAID` and settle to the seller's bank/MoMo recipient via Paystack Transfers API.

### 4. Seller Verification, Complimentary Pro, Returns & Safety Reports

- **Seller Verification**: Users can finish store setup immediately while incoming orders stay gated until verification (`POST /auth/submit-verification`) is approved by Admin (`/admin/approve/:id`), which activates the store and automatically grants **30 days of complimentary Verndly Pro**.
- **Returns & Disputes**: Buyers open a `ReturnRequest` within 3 days of delivery; sellers have a 48-hour response SLA before buyer/system escalation (`POST /orders/:id/return/escalate`) to admin arbitration and direct Paystack refund reversal.
- **Buyer Reports**: Buyers can report suspicious listings or stores (`POST /reports`) for moderation in the Admin Reports queue.

---

## External Integrations

- **Google Gemini API (Verndly AI)**: Vision & structured-JSON model chain powering conversational buyer search, photo-to-listing, listing polish, share card copy, storefront onboarding, and catalog extraction.
- **Cloudinary**: Permanent media storage, remote URL mirroring, and responsive `f_auto,q_auto,w_<width>` image & video poster delivery.
- **Paystack**: Custodial escrow checkout, HMAC-verified webhooks, refunds, and Transfers API seller payouts.
- **Resend**: Transactional and admin broadcast emails.
- **Loops.so**: Newsletter, product updates, and audience automations.
- **Arkesel**: SMS OTP for 2FA, all-seller order SMS notifications, admin verification alerts, and Admin SMS Broadcast Center.
- **Sentry**: Production error tracking across API (`@sentry/nestjs`) and Web (`@sentry/nextjs` with `/monitoring/*` tunnel).

---

## Performance Optimizations

- **Slimmed SSR HTML & Responsive Media**: Homepage RSC `initialData` serializers strip unused descriptions/variant matrices/schemas before HTML emission (cutting homepage HTML well below 200 KB); `cloudinaryImage()` and `cloudinaryVideoPoster()` serve exact DPR-matched WebP/AVIF assets and hover-only video playback.
- **AI Search Caching & Fast Failover**: 5-minute category cache, 5-minute LRU query-plan cache, sticky healthy-model promotion, and 5s search budget with deterministic fallback.
- **Multi-Layer Data Caching**: Redis caching (with automatic in-memory fallback) for categories and top Pro stores.
- **Client-Side Image Compression & Cropping**: `browser-image-compression` shrinks seller uploads before network transfer; WhatsApp screenshot crops run locally on `<canvas>`.
- **Database Indexing**: Critical lookup columns (`product.category`, `store_link`, `payment_logs.event_id`, `order_items.seller_id`) are indexed for fast queries.
