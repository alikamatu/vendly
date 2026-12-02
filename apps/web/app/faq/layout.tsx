import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';
import FaqJsonLd from '@/components/seo/FaqJsonLd';
import BreadcrumbJsonLd from '@/components/seo/BreadcrumbJsonLd';
import { SITE_FAQ_ITEMS } from '@/lib/content/faq';

export const metadata: Metadata = buildMetadata({
  title: 'Frequently Asked Questions (FAQ) — Buyer Protection & Shopping Guide',
  description:
    'Answers on Verndly AI shopping, 3-day Paystack escrow protection, returns, distance delivery, seller verification, and the flat 4% seller fee.',
  path: '/faq',
  keywords: [
    'Verndly FAQ',
    'buyer protection Ghana',
    'Paystack escrow Ghana',
    'how to buy on Verndly',
    'returns policy Ghana',
    'seller verification',
  ],
});

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', path: '/' },
          { name: 'FAQ', path: '/faq' },
        ]}
      />
      <FaqJsonLd
        items={SITE_FAQ_ITEMS.map((item) => ({
          question: item.question,
          answer: item.answer,
        }))}
      />
      {children}
    </>
  );
}
