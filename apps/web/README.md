# Verndly Web Storefront

The primary marketplace frontend for Verndly, built with Next.js 16+ (App Router) and Tailwind CSS v4, where buyers shop verified Ghanaian stores with Verndly AI and entrepreneurs run escrow-protected storefronts.

## Getting Started

1. **Dependencies**: From the monorepo root:
   ```bash
   pnpm install
   ```
2. **Environment Setup**:
   ```bash
   cd apps/web
   cp .env.example .env.local
   ```
   Ensure `NEXT_PUBLIC_API_URL` points to your running API (default: `http://localhost:1000`).

## Available Scripts

- `pnpm --filter @vendly/web dev`: Starts the Next.js development server (port 3000).
- `pnpm --filter @vendly/web build`: Compiles the application for production.
- `pnpm --filter @vendly/web exec tsc --noEmit`: Runs TypeScript type checking.

## Key Features

- **AI-Native Homepage & Conversational Assistant (`/`, `/homepage`)**:
  - Immediate SSR hero (`AiNativeHero`) featuring the 3D radial-shaded `HeroVerndlyOrb`, live thought pill, and in-place natural-language search results.
  - Site-wide multi-turn **Verndly AI Assistant** drawer (`VerndlyAiAssistant`), upgraded Mega-Navbar (`NavbarMegaMenu`), Top-Selling Categories, Cookie-Consented Personalized Recommendations, and Checked Seller Experience Reviews (`SellerExperienceReviews`).
- **Sized Catalog & Variant UX (`/products`, `/product/[id]`)**:
  - Full-bleed responsive masonry grid (`columns-2` to `2xl:columns-6`), on-demand filter drawer, and 14-department / 72-subcategory navigation.
  - Inline card size & colour selection (`CardVariantChooser`, `ColourSwatches`), required variant selection on PDP (`VariantPicker`, `VariantChoiceModal`), touch-swipeable mobile galleries, right-sidebar Buy Now drawer (`QuickCheckoutModal`) with distance-based delivery pricing and device geolocation, direct Share Product modal (`ShareProductModal`), and buyer safety reporting (`ReportModal`).
  - Seller self-purchase protection (`lib/utils/ownership.ts`) swaps buy controls for **Manage Product** on owned listings.
- **Category-Driven Seller Product Forms & Importers (`/dashboard/products/*`)**:
  - `CatalogProductFields.tsx` adapts dynamically to the selected category/subcategory — apparel and footwear automatically unlock multi-size & colour selectors without duplicate spec inputs, while general specs stay focused on Stock, Brand, Warranty, SKU, and Search Tags.
  - **Upload Product (Verndly AI)**, **From Website (`WebsiteImportPanel`)**, **From WhatsApp (`WhatsAppImportPanel`)**, and **AI Storefront Onboarding (`VerndlyAiOnboardingBar`)**.
- **Performance, Accessibility & SEO**:
  - Responsive Cloudinary image & video poster delivery (`lib/cloudinary-url.ts` using `f_auto,q_auto,w_<width>`), lazy hover-only product card videos with `<track kind="captions">`, zero forced-reflow layout passes, and WCAG AA contrast.
  - Slimmed homepage RSC `initialData` serializers in `app/page.tsx` keep live HTML well below 200 KB, paired with `useHomeData.ts` skipping redundant initial client refetches when SSR hydrated.
  - Dynamic `/sitemap.xml`, AI-crawler-aware `/robots.txt`, `/llms.txt` & `/llms-full.txt`, Organization/WebSite/Product/Store/FAQ/SellerExperience/ItemList JSON-LD, 152-char meta descriptions, `@verndly` Twitter Cards, SVG + 32×32 PNG + multi-size ICO favicons, and retina 4:5 Pro share cards (`/api/cards/product/:id`).

## Security Headers

`next.config.ts` ships a strict response-header policy on every route:

- **Content-Security-Policy** allowing `'self'`, `https:` and `blob:` images, Paystack JS + iframe, Vercel analytics/insights hosts, the configured API host, and Google Fonts.
- **Cross-Origin-Opener-Policy**: `same-origin-allow-popups` (keeps Paystack & Google OAuth popups working while isolating top-level browsing context).
- **X-Frame-Options: DENY**, **X-Content-Type-Options: nosniff**, **Referrer-Policy: strict-origin-when-cross-origin**, **HSTS** (2 years, `includeSubDomains`, `preload`), and strict **Permissions-Policy**.

## Error Monitoring (Sentry)

`@sentry/nextjs` is wired across Client (`sentry.client.config.ts`), Server (`sentry.server.config.ts`), and Edge (`sentry.edge.config.ts`) runtimes via `instrumentation.ts`, `app/global-error.tsx`, and the `/monitoring/*` tunnel. Set `NEXT_PUBLIC_SENTRY_DSN` to enable.

## Architecture & Directory Layout

- **Routes (`app/`)**: 85+ App Router routes spanning marketplace discovery, category SEO landing pages (`/categories/[slug]`), editorial journal (`/blog/[slug]`), buyer protection & legal pages, seller dashboards, importers, and verified storefronts (`/s/[slug]`).
- **Components (`components/`)**: Grouped by domain (`ai`, `auth`, `common`, `cookies`, `dashboard`, `editorial`, `home`, `homepage`, `layout`, `onboarding`, `orders`, `product-detail`, `products`, `products-browser`, `report`, `reviews`, `seo`, `settings`, `store`, `stores-browser`, and `ui`).
- **State & Data**: Zustand, React Contexts (Auth, Cart, Favorites, Theme), custom hooks (`hooks/`), and typed API clients (`lib/api/`).
