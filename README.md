# Verndly — Ghana’s AI-Native Marketplace for Verified Stores

Verndly is an AI-native, escrow-protected marketplace built for verified independent businesses, brands, and young entrepreneurs in Ghana. By shifting commerce away from risky DM transfers, Verndly pairs conversational AI shopping and instant multi-channel catalog onboarding with a **3-day Paystack escrow** buyer protection window and a **flat 4% all-in seller fee** (Paystack processing included).

![Node](https://img.shields.io/badge/Node.js-v20+-green)
![pnpm](https://img.shields.io/badge/pnpm-v9+-orange)
![NestJS](https://img.shields.io/badge/NestJS-v11-ea2845)
![Next.js](https://img.shields.io/badge/Next.js-v16-black)
![Expo](https://img.shields.io/badge/Expo-React_Native-000020)
![Prisma](https://img.shields.io/badge/Prisma-v7-2d3748)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-v16-336791)

## Project Overview

The project is a pnpm + Turborepo monorepo containing four applications and shared configuration packages:

### Applications

- **API** (`apps/api`): NestJS backend (24 feature modules) powering Verndly AI, the 14-department / 72-subcategory sized catalog, multi-channel importers, Paystack escrow & payouts, distance-based delivery pricing, SMS/email notifications, buyer reporting, and built-in admin APIs.
- **Web Storefront** (`apps/web`): Next.js 16+ App Router application for AI-assisted shopping, verified seller storefronts (`/s/[slug]`), seller dashboards, SEO/AEO landing pages, and editorial guides.
- **Admin Dashboard** (`apps/admin`): Next.js management console for seller verification approvals, order & escrow oversight, return disputes, buyer reports, seller experience reviews, SMS & email broadcast centers, and notification management.
- **Mobile App** (`apps/mobile`): Expo / React Native companion app with minimal web-aligned UI, 60fps Reanimated motion, Verndly AI Assistant sheet with 3D orb, multi-size/colour variant sheets, and Paystack checkout.

### Shared Packages

| Package                     | Description                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@vendly/eslint-config`     | Shared ESLint base config used by the mobile app.                                                           |
| `@vendly/typescript-config` | Shared TypeScript configs (`base`, `nextjs`). The web and admin apps extend `nextjs`, which extends `base`. |

## Core Features

- **Verndly AI (Buyer & Seller Intelligence)**:
  - **In-Place AI Hero Search & Conversational Assistant**: Shoppers search in natural language directly in the hero (`AiNativeHero`) or open the multi-turn **Verndly AI Assistant** drawer (Web & Mobile) backed by fast-mode caching and deterministic fallback.
  - **Seller AI Suite**: Photo-to-listing & bulk photo grouping (up to 20 images), AI listing copy polish, Pro share card copy generation, and AI-guided storefront onboarding (`VerndlyAiOnboardingBar`).
- **Sized & Structured Catalog (14 Departments, 72 Subcategories)**:
  - Canonical catalog covering **Fashion**, **Shoes & Footwear**, **Electronics**, **Home & Furniture**, **Beauty & Personal Care**, **Sports & Fitness**, **Groceries & Food**, **Baby & Kids**, **Health & Wellness**, **Vehicles & Auto Parts**, **Books & Stationery**, **Tools & Hardware**, **Pets & Animals**, and **Gifts & Hampers**.
  - Category-aware product forms automatically surface multi-size & colour selectors for apparel/footwear and category-specific specs on demand.
  - Shoppers pick required sizes and colour swatches directly from product cards (`CardVariantChooser`), PDPs (`VariantPicker`), or mobile `VariantSheet` before adding to cart.
- **Multi-Channel Catalog Import**:
  - **From Website**: Import single product links or full catalogs from Shopify, WooCommerce, JSON-LD storefronts, and client-rendered Next.js/React SPAs with automatic semantic category matching, SSRF-hardened proxied previews, and permanent Cloudinary mirroring.
  - **From WhatsApp Business**: Import via WhatsApp catalog screenshots (with Verndly AI product photo auto-cropping), `wa.me/p/...` product links, Meta Commerce CSV exports, or Meta Graph API sync.
  - **Bulk CSV**: Spreadsheet batch product upload.
- **3-Day Paystack Escrow & Seller Economics**:
  - Payments via MTN Mobile Money, Telecel Cash, AirtelTigo Money, Visa, and Mastercard are held in Paystack escrow through delivery plus a **3-day buyer inspection window** (`escrow_release_days = 3`).
  - Released orders retain an explicit `ESCROW_PAID` state; hourly automated escrow sweeps settle matured orders with no open return claim.
  - **Flat 4% all-in seller fee** (Paystack collection included), zero monthly rent on standard storefronts, and **30 days of complimentary Verndly Pro** automatically granted upon seller approval.
- **Distance-Based Delivery & Storefront Fulfillment**:
  - Sellers pin their store coordinates and configure fulfillment modes (Store Pickup, Delivery, or Both) with distance-based delivery pricing; nearby buyers benefit from device geolocation distance calculation.
  - Unverified sellers can finish store setup and draft products while incoming orders stay safely gated until identity verification is approved.
- **Trust, Safety, Reviews & Notifications**:
  - Verified-purchase product & store reviews with seller replies, checked **Seller Experience Reviews** featured on the homepage, buyer product/store reporting (`/reports`), account lifecycle controls, 10-digit Ghana phone normalization, and self-purchase guards (frontend + backend).
  - Order SMS alerts via Arkesel enabled for all sellers, plus Admin SMS & Email broadcast centers with live email preview and notification archive/save controls.
- **Performance, SEO & AI Search Discovery**:
  - Dynamic XML sitemap, AI-crawler-aware `robots.txt`, `llms.txt` & `llms-full.txt`, Organization/WebSite/Product/Store/FAQ/SellerExperience/ItemList JSON-LD, retina 4:5 Pro share cards, Cloudinary responsive image delivery (`f_auto,q_auto`), slimmed homepage RSC HTML payloads, and SVG + 32×32 PNG + multi-size ICO favicons.

## Tech Stack

### Backend (API)

- **Framework**: [NestJS](https://nestjs.com/) (v11)
- **Database & ORM**: [PostgreSQL](https://www.postgresql.org/) + [Prisma](https://www.prisma.io/) (v7)
- **AI**: Google Gemini API powering **Verndly AI**
- **Media Storage**: [Cloudinary](https://cloudinary.com/) (Images & Videos)
- **Email & Automations**: [Resend](https://resend.com/) & [Loops.so](https://loops.so/)
- **SMS / 2FA & Order Alerts**: Arkesel
- **Caching**: Redis (with automatic in-memory fallback)
- **Payments**: [Paystack](https://paystack.com/)
- **Monitoring**: [Sentry](https://sentry.io/)

### Frontend (Web, Admin & Mobile)

- **Web & Admin**: [Next.js 16+](https://nextjs.org/) (App Router), [Tailwind CSS v4](https://tailwindcss.com/), [Framer Motion](https://www.framer.com/motion/), [Zustand](https://github.com/pmndrs/zustand), [Lucide React](https://lucide.dev/), `sonner`
- **Mobile**: [Expo](https://expo.dev) / React Native, Expo Router, NativeWind, `react-native-reanimated`, `react-native-svg`, `expo-image`, `expo-haptics`, TanStack React Query

## Getting Started

### Prerequisites

- Node.js (v20+)
- pnpm (v9+)
- PostgreSQL instance
- Redis instance (optional, falls back to in-memory)
- Paystack, Cloudinary, Resend, Arkesel, and Gemini API credentials

### Installation

1. **Clone the repository**:

   ```bash
   git clone https://github.com/alikamatu/vendly.git
   cd vendly
   ```

2. **Install dependencies**:

   ```bash
   pnpm install
   ```

3. **Environment Setup**:
   Copy `.env.example` to `.env` in `apps/api` and `apps/mobile`, and `.env.local` in `apps/web`:

   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   cp apps/mobile/.env.example apps/mobile/.env
   ```

4. **Database Migration & Seeding** (Run from root):

   ```bash
   pnpm --filter @vendly/api exec prisma generate
   pnpm --filter @vendly/api exec prisma migrate dev
   pnpm --filter @vendly/api run db:seed
   ```

5. **Running Locally**:
   Start development servers using Turborepo:

   ```bash
   pnpm dev
   ```

   - API: port `1000` (`nest start --watch`)
   - Web: port `3000` (`next dev`)
   - Admin: port `3002` (`next dev --port 3002`)
   - Mobile: Expo dev server (`pnpm --filter @vendly/mobile dev`)

## Documentation

- [Architecture Deep Dive](ARCHITECTURE.md)
- [API Reference](API_REFERENCE.md)
- [API Documentation](apps/api/README.md)
- [Web Storefront Documentation](apps/web/README.md)
- [Mobile App Documentation](apps/mobile/README.md)
- [Admin Dashboard Documentation](apps/admin/README.md)
- [Payment Implementation](PAYMENT_IMPLEMENTATION.md)
- [Loops Integration](docs/LOOPS_INTEGRATION.md)
- [Contribution Guidelines](CONTRIBUTING.md)
- [AWS Setup Guide](AWS_SETUP.md)

## License

This project is licensed under the UNLICENSED license. See the project leads for details.
