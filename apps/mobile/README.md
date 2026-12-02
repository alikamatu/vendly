# Verndly Mobile App

React Native mobile application for the Verndly marketplace, built with [Expo](https://expo.dev), [Expo Router](https://docs.expo.dev/router/introduction/), [NativeWind](https://www.nativewind.dev/), and [React Native Reanimated](https://docs.swmansion.com/react-native-reanimated/).

## Tech Stack

- **Framework**: Expo managed workflow with Continuous Native Generation (CNG)
- **Routing**: Expo Router (file-based navigation with typed routes)
- **Styling & Motion**: NativeWind (minimal monochrome palette matching the Verndly web storefront) + `react-native-reanimated` 60/120fps spring primitives (`src/components/motion.tsx`) + `expo-haptics`
- **Graphics & Media**: `expo-image` (edge-to-edge `contentFit="cover"` cards) and `react-native-svg` (3D radial-shaded Verndly AI sphere)
- **State & Caching**: TanStack React Query + React Context (`Auth`, `Cart`, `Favorites`, `AiProvider`)
- **Storage**: `expo-secure-store` for auth JWTs (iOS Keychain / Android Keystore) + `@react-native-async-storage/async-storage` for carts and preferences
- **Payments**: Paystack 3-day escrow checkout via in-app browser (`expo-web-browser`) and backend payment verification

---

## Features

### Buyer Experience (Web Parity)

- **Verndly AI Assistant (`VerndlyAiSheet` & `VerndlyAiOrb`)**: Tap the 3D radial-shaded Verndly AI sphere from Home, Explore, or Stores to run natural-language shopping queries, tap quick prompts, and open matched verified products directly.
- **Minimal Home & Explore Tabs**: Clean web-aligned monochrome UI with smooth spring motion, 14-department & subcategory browsing (`/categories`), live search, sort options, discounts, and 2-column edge-to-edge cover masonry product grids.
- **Sized Variants & Colour Swatches (`VariantSheet`, `ColourSwatches`)**: Products with sizes or colours open an interactive bottom variant sheet (and inline PDP selectors) before adding to cart, keeping cart items variant-accurate.
- **Product Details (`/product/[id]`)**: Full-bleed swipeable gallery, discount indicators, live stock counter, colour swatches & size picker, verified store card, and haptic add-to-cart feedback.
- **Verified Stores (`/stores` & `/store/[slug]`)**: Browse verified Ghanaian storefronts with ratings, service areas, and store catalogs.
- **Cart & Escrow Checkout (`/cart`, `/checkout/[storeLink]`)**: Multi-vendor cart grouped by store, Store Pickup or Delivery checkout, Paystack escrow payment via in-app browser, and 10-digit Ghana phone normalization.
- **Orders (`/orders` & `/orders/[id]`)**: Order history, 3-day escrow inspection status, WhatsApp vendor messaging, payment retry, and cancellations.
- **Favorites & Account (`/favorites`, `/account`)**: Optimistic heart sync, saved addresses, profile management, and secure logout.

### Authentication & Security

- Email + password sign-in with full **Two-Factor Authentication (2FA)** support (TOTP authenticator codes, SMS OTPs with resend, and backup codes).
- Buyer registration with 10-digit Ghana phone validation, password rules, and terms agreement.
- Forgot password workflow and automatic session handling on `401`.

---

## Getting Started

### 1. Environment Configuration

Copy `.env.example` to `.env`:

```bash
cp apps/mobile/.env.example apps/mobile/.env
```

Set `EXPO_PUBLIC_API_URL`:

- **Physical Device**: Use your computer's local network IP (e.g., `http://192.168.1.50:1000`), not `localhost`.
- **Android Emulator**: `http://10.0.2.2:1000`.
- **iOS Simulator**: `http://localhost:1000`.

### 2. Run the App

From the repository root:

```bash
# Start Metro bundler (scan QR code with Expo Go on iOS or Android)
pnpm --filter @vendly/mobile dev

# Or run directly on an emulator:
pnpm --filter @vendly/mobile android
pnpm --filter @vendly/mobile ios
pnpm --filter @vendly/mobile web
```

### 3. Quality Checks

```bash
pnpm --filter @vendly/mobile exec tsc --noEmit
pnpm --filter @vendly/mobile lint
pnpm --filter @vendly/mobile doctor
```
