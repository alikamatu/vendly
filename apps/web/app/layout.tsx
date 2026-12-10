import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import ThemeProvider from '../lib/contexts/theme';
import { AuthProvider } from '../lib/contexts/auth-context';
import { CartProvider } from '../lib/contexts/cart-context';
import { StoreGuard } from '../components/auth/store-guard';
import { AuthModalProvider } from '../lib/contexts/auth-modal-context';
import AuthModal from '../components/auth/AuthModal';
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION, TWITTER_HANDLE } from '@/lib/seo';
import OrganizationJsonLd from '@/components/seo/OrganizationJsonLd';
import { Analytics } from '@vercel/analytics/next';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — Marketplace for Independent Businesses`,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    'Verndly',
    'marketplace',
    'Ghana marketplace',
    'young entrepreneurs',
    'small business',
    'independent sellers',
    'online shopping Ghana',
    'buy from local stores',
  ],
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  formatDetection: { email: false, address: false, telephone: false },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE_URL,
    siteName: SITE_NAME,
    title: `${SITE_NAME} — Marketplace for Independent Businesses`,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: `${SITE_URL}/opengraph-image`,
        width: 1200,
        height: 630,
        alt: SITE_NAME,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    site: TWITTER_HANDLE,
    creator: TWITTER_HANDLE,
    title: `${SITE_NAME} — Marketplace for Independent Businesses`,
    description: SITE_DESCRIPTION,
    images: [`${SITE_URL}/opengraph-image`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: SITE_NAME,
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
  width: 'device-width',
  initialScale: 1,
};

import { FavoriteProvider } from '../lib/contexts/favorite-context';
import SiteFooter from '../components/layout/SiteFooter';
import Toaster from '../components/ui/Toaster';
import PwaInstallPrompt from '../components/pwa/PwaInstallPrompt';
import VerndlyAiAssistant from '../components/ai/VerndlyAiAssistant';
import AccountStatusBanner from '../components/account/AccountStatusBanner';
import DeliveryConfirmationBanner from '../components/orders/DeliveryConfirmationBanner';
import CookieConsentBanner from '../components/cookies/CookieConsentBanner';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        {/*
          Eager TCP + TLS handshakes for the two origins every page hits:
          Cloudinary (every product image) and the API. preconnect opens the
          socket; dns-prefetch is a cheap fallback for browsers that ignore
          preconnect under hint pressure.
        */}
        <link rel="preconnect" href="https://res.cloudinary.com" />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />
        {process.env.NEXT_PUBLIC_API_URL && (
          <>
            <link rel="preconnect" href={process.env.NEXT_PUBLIC_API_URL} crossOrigin="" />
            <link rel="dns-prefetch" href={process.env.NEXT_PUBLIC_API_URL} />
          </>
        )}
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}>
        <OrganizationJsonLd />
        <ThemeProvider>
          <AuthProvider>
            <AuthModalProvider>
              <FavoriteProvider>
                <CartProvider>
                  <StoreGuard>
                    <AccountStatusBanner />
                    <DeliveryConfirmationBanner />
                    {children}
                    <SiteFooter />
                    <AuthModal />
                    <Toaster />
                    <VerndlyAiAssistant />
                    <PwaInstallPrompt />
                    <CookieConsentBanner />
                  </StoreGuard>
                </CartProvider>
              </FavoriteProvider>
            </AuthModalProvider>
          </AuthProvider>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
