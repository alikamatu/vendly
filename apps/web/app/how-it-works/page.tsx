import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  PackageCheck,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  Upload,
} from 'lucide-react';
import Header from '@/components/layout/Header';
import { buildMetadata } from '@/lib/seo';
import BreadcrumbJsonLd from '@/components/seo/BreadcrumbJsonLd';
import FaqJsonLd from '@/components/seo/FaqJsonLd';
import { EscrowFlowSvg } from '@/components/editorial/VisualDiagrams';

export const metadata = buildMetadata({
  title: 'How Verndly Works — AI Shopping, Verified Stores & 3-Day Escrow',
  description:
    'See how buying and selling work on Verndly Ghana: shop with Verndly AI, pay safely via 3-day Paystack escrow, or open a verified store in minutes.',
  path: '/how-it-works',
  keywords: [
    'how verndly works',
    'verndly ghana marketplace',
    'paystack escrow shopping ghana',
    'how to sell on verndly',
    'verified online stores ghana',
  ],
});

const BUYER_STEPS = [
  {
    step: '01',
    Icon: Search,
    title: 'Discover with Verndly AI or browse 14 departments',
    detail:
      'Ask Verndly AI in plain English (e.g. “sneakers size 43 under GH₵ 350”) or filter verified stores by category, subcategory, size, and colour.',
  },
  {
    step: '02',
    Icon: CreditCard,
    title: 'Pay safely via Paystack Escrow (GH₵ 0 buyer fee)',
    detail:
      'Checkout with MTN Mobile Money, Telecel Cash, AirtelTigo Money, Visa, or Mastercard. Funds stay held securely in Paystack escrow — never sent to a personal DM wallet.',
  },
  {
    step: '03',
    Icon: Truck,
    title: 'Receive via doorstep delivery or free Store Pickup',
    detail:
      'Sellers dispatch via configured distance-priced delivery zones or let you pick up directly at their store with instant order status updates.',
  },
  {
    step: '04',
    Icon: PackageCheck,
    title: 'Inspect for 3 full days before payout settles',
    detail:
      'Confirm receipt once happy so the seller gets paid immediately, or open a protected return claim within 3 calendar days for wrong, defective, or damaged items.',
  },
];

const SELLER_STEPS = [
  {
    step: '01',
    Icon: Upload,
    title: 'Launch your storefront in minutes with AI',
    detail:
      'Draft your bio and policies with Verndly AI, and add products from raw photos (up to 20 at once), an existing website URL, or WhatsApp Business catalog screenshots.',
  },
  {
    step: '02',
    Icon: BadgeCheck,
    title: 'Verify in 24–48 hours & unlock 30 days free Pro',
    detail:
      'Submit an existing Instagram/TikTok/Shopify link, your Ghana Card + sales proof, or complete a quick Accra team review. Approved sellers automatically receive 30 days of Verndly Pro.',
  },
  {
    step: '03',
    Icon: Store,
    title: 'Run your store on your own terms',
    detail:
      'Set exact sizes and colour variants, pin your store for distance delivery pricing, get instant order SMS alerts, and open or pause your shop anytime.',
  },
  {
    step: '04',
    Icon: CheckCircle2,
    title: 'Keep 96% of every sale — GH₵ 0 monthly rent',
    detail:
      'Pay a single flat 4% all-in fee on completed sales (Paystack collection included) with zero monthly rent and zero forced seller shipping deductions.',
  },
];

const HOW_IT_WORKS_FAQS = [
  {
    question: 'Do buyers pay extra for Paystack escrow protection on Verndly?',
    answer:
      'No. Every eligible online order paid on Verndly includes 3-day Paystack escrow protection automatically at GH₵ 0 buyer surcharge.',
  },
  {
    question: 'When does a seller receive payout for an order?',
    answer:
      'Funds are held safely in Paystack escrow through delivery plus a 3-calendar-day buyer inspection window. Payout releases immediately when the buyer confirms receipt, or automatically after 3 days if no return claim is open.',
  },
  {
    question: 'Can I set up my store before verification is approved?',
    answer:
      'Yes. You can create your storefront and upload products right away. Incoming orders stay safely paused until your verification is approved (typically within 24–48 hours).',
  },
  {
    question: 'Can a seller temporarily close their shop when restocking or away?',
    answer:
      'Yes. Sellers can close and reopen their shop in one tap from the Seller Dashboard or Store Settings, with an optional message for shoppers and an optional automatic reopen date and time.',
  },
];

export default function HowItWorksPage() {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', path: '/' },
          { name: 'How It Works', path: '/how-it-works' },
        ]}
      />
      <FaqJsonLd items={HOW_IT_WORKS_FAQS} />

      <Header />

      <main className="mx-auto max-w-6xl space-y-24 px-4 pb-28 pt-16 md:space-y-32 md:px-8 md:pt-24">
        {/* Hero */}
        <section className="max-w-4xl space-y-8">
          <div className="bg-surface text-foreground inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-medium uppercase tracking-[0.14em]">
            <Sparkles className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            How Verndly Works
          </div>

          <h1 className="text-4xl font-medium leading-[1.06] tracking-tight sm:text-5xl md:text-6xl">
            Built for trust on both sides.{' '}
            <span className="text-muted">Simple for shoppers, fair for independent stores.</span>
          </h1>

          <p className="text-muted max-w-2xl text-base leading-relaxed md:text-lg">
            Verndly replaces risky DM transfers with AI-assisted discovery, verified Ghanaian
            storefronts, and 3-day Paystack escrow protection — whether you are buying your next
            outfit or scaling your own brand.
          </p>

          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <Link
              href="/products"
              className="bg-foreground text-background inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 text-sm font-medium transition-opacity hover:opacity-90"
            >
              Start Shopping
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/sell"
              className="bg-surface text-foreground hover:bg-foreground/[0.06] inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 text-sm font-medium transition-colors"
            >
              Open Your Store
            </Link>
          </div>
        </section>

        {/* For Shoppers */}
        <section className="space-y-10" aria-labelledby="how-buying-works">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-red-600 dark:text-red-400">
              For Shoppers
            </p>
            <h2 id="how-buying-works" className="text-3xl font-medium tracking-tight md:text-4xl">
              Four steps from discovery to protected delivery.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BUYER_STEPS.map(({ step, Icon, title, detail }) => (
              <div
                key={step}
                className="bg-surface flex flex-col justify-between gap-6 rounded-3xl p-7"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="bg-background text-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-muted font-mono text-xs">{step}</span>
                  </div>
                  <h3 className="text-foreground text-base font-medium leading-snug tracking-tight">
                    {title}
                  </h3>
                  <p className="text-muted text-xs leading-relaxed">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Escrow Flow Diagram */}
        <section className="space-y-8" aria-labelledby="escrow-money-flow">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
              3-Day Paystack Escrow
            </p>
            <h2 id="escrow-money-flow" className="text-3xl font-medium tracking-tight md:text-4xl">
              How money moves safely on every order.
            </h2>
            <p className="text-muted text-sm leading-relaxed md:text-base">
              Buyers never risk sending Mobile Money to a stranger, and sellers never ship without
              confirmed funds secured in Paystack.
            </p>
          </div>

          <div className="bg-surface rounded-3xl p-6 sm:p-10">
            <EscrowFlowSvg />
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/payment-security"
              className="bg-surface text-foreground hover:bg-foreground/[0.06] inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition-colors"
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Read Payment Security Details
            </Link>
            <Link
              href="/buyer-protection"
              className="bg-surface text-foreground hover:bg-foreground/[0.06] inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition-colors"
            >
              <Clock className="h-4 w-4" />
              3-Day Buyer Protection Policy
            </Link>
          </div>
        </section>

        {/* For Sellers */}
        <section className="space-y-10" aria-labelledby="how-selling-works">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-red-600 dark:text-red-400">
              For Independent Sellers
            </p>
            <h2 id="how-selling-works" className="text-3xl font-medium tracking-tight md:text-4xl">
              Go from product photos to verified storefront in minutes.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SELLER_STEPS.map(({ step, Icon, title, detail }) => (
              <div
                key={step}
                className="bg-surface flex flex-col justify-between gap-6 rounded-3xl p-7"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="bg-background text-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-muted font-mono text-xs">{step}</span>
                  </div>
                  <h3 className="text-foreground text-base font-medium leading-snug tracking-tight">
                    {title}
                  </h3>
                  <p className="text-muted text-xs leading-relaxed">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="space-y-8" aria-labelledby="how-it-works-faq">
          <h2 id="how-it-works-faq" className="text-2xl font-medium tracking-tight md:text-3xl">
            Frequently asked questions
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {HOW_IT_WORKS_FAQS.map((faq) => (
              <div key={faq.question} className="bg-surface space-y-2 rounded-3xl p-6">
                <h3 className="text-foreground text-sm font-semibold">{faq.question}</h3>
                <p className="text-muted text-xs leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
