import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  CreditCard,
  KeyRound,
  Lock,
  RefreshCcw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import Header from '@/components/layout/Header';
import { buildMetadata } from '@/lib/seo';
import BreadcrumbJsonLd from '@/components/seo/BreadcrumbJsonLd';
import FaqJsonLd from '@/components/seo/FaqJsonLd';
import { EscrowFlowSvg } from '@/components/editorial/VisualDiagrams';

export const metadata = buildMetadata({
  title: 'Payment Security & Paystack Escrow — How Verndly Protects Your Money',
  description:
    'Learn how Verndly secures Mobile Money and card payments with Paystack PCI-DSS checkout, 3-day custodial escrow, 2FA, and verified seller payouts.',
  path: '/payment-security',
  keywords: [
    'verndly payment security',
    'paystack escrow ghana',
    'safe mobile money shopping ghana',
    'pci dss checkout ghana',
    'online shopping fraud protection ghana',
  ],
});

const SECURITY_PILLARS = [
  {
    Icon: CreditCard,
    title: 'Paystack PCI-DSS Level 1 Checkout',
    detail:
      'Every Mobile Money and card payment runs directly through Paystack. Verndly never sees, touches, or stores your card number, CVV, or Mobile Money PIN.',
  },
  {
    Icon: ShieldCheck,
    title: '3-Day Custodial Escrow (ESCROW_PAID)',
    detail:
      'Paid funds stay locked in Paystack custodial escrow through delivery plus a 3-calendar-day inspection window before releasing to the seller’s payout ledger.',
  },
  {
    Icon: Lock,
    title: 'Cryptographic Webhook & Ledger Integrity',
    detail:
      'Every Paystack payment event is verified with HMAC-SHA512 signatures (timing-safe comparison), atomically deduplicated, and recorded in a double-entry ledger.',
  },
  {
    Icon: BadgeCheck,
    title: 'Verified Sellers & Safe Order Gating',
    detail:
      'New stores cannot receive checkout orders until they pass Verndly identity verification. Sellers are also blocked from purchasing their own listings.',
  },
  {
    Icon: KeyRound,
    title: '2FA & OTP-Locked Payout Changes',
    detail:
      'Protect your account with TOTP authenticator or SMS 2FA. Sellers must pass a 6-digit OTP/2FA verification before any bank or MoMo payout account can be altered.',
  },
  {
    Icon: RefreshCcw,
    title: 'Direct MoMo & Card Refunds',
    detail:
      'Approved claims within the 3-day window trigger direct Paystack gateway reversals back to your original Mobile Money wallet or bank card — never trapped as store credit.',
  },
];

const PAYMENT_METHODS = [
  {
    name: 'MTN Mobile Money',
    detail: 'Instant prompt approval on your phone via Paystack.',
  },
  {
    name: 'Telecel Cash & AirtelTigo Money',
    detail: 'Fully supported Mobile Money checkout with escrow protection.',
  },
  {
    name: 'Visa & Mastercard',
    detail: '3D-Secure debit and credit card checkout in GH₵.',
  },
];

const SECURITY_FAQS = [
  {
    question: 'Does Verndly store my card details or Mobile Money PIN?',
    answer:
      'No. All payment authorization happens directly inside Paystack’s PCI-DSS Level 1 certified checkout gateway. Verndly only stores your non-sensitive transaction reference and order receipt.',
  },
  {
    question: 'How does Verndly prevent fake Mobile Money screenshot scams?',
    answer:
      'Orders are only confirmed after Paystack’s server sends a cryptographically signed HMAC-SHA512 charge.success webhook directly to Verndly’s API. Sellers never have to trust screenshots.',
  },
  {
    question: 'What if someone tries to change a seller’s payout bank or MoMo number?',
    answer:
      'Once payout details are configured, Verndly locks them behind mandatory 6-digit email OTP or authenticator 2FA confirmation before any update is saved.',
  },
  {
    question: 'What fees apply to payments and seller payouts?',
    answer:
      'Buyers pay GH₵ 0 escrow surcharge. Verified sellers pay a flat 4% all-in fee on completed sales (including Paystack’s 1.95% collection fee); standard Paystack transfer fees (GH₵ 1 to MoMo, GH₵ 8 to bank) apply on payout settlement.',
  },
];

export default function PaymentSecurityPage() {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', path: '/' },
          { name: 'Payment Security', path: '/payment-security' },
        ]}
      />
      <FaqJsonLd items={SECURITY_FAQS} />

      <Header />

      <main className="mx-auto max-w-6xl space-y-24 px-4 pb-28 pt-16 md:space-y-32 md:px-8 md:pt-24">
        {/* Hero */}
        <section className="max-w-4xl space-y-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-4 py-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
            <Lock className="h-3.5 w-3.5" />
            PCI-DSS Level 1 · 3-Day Custodial Escrow
          </div>

          <h1 className="text-4xl font-medium leading-[1.06] tracking-tight sm:text-5xl md:text-6xl">
            Bank-grade payment security.{' '}
            <span className="text-muted">Engineered to eliminate online shopping scams.</span>
          </h1>

          <p className="text-muted max-w-2xl text-base leading-relaxed md:text-lg">
            Every GH₵ paid on Verndly is processed through Paystack, verified cryptographically, and
            held in 3-day custodial escrow until you receive and inspect your order.
          </p>

          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <Link
              href="/buyer-protection"
              className="bg-foreground text-background inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 text-sm font-medium transition-opacity hover:opacity-90"
            >
              Read 3-Day Buyer Protection
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/how-it-works"
              className="bg-surface text-foreground hover:bg-foreground/[0.06] inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 text-sm font-medium transition-colors"
            >
              See How Verndly Works
            </Link>
          </div>
        </section>

        {/* Security Pillars */}
        <section className="space-y-10" aria-labelledby="security-architecture">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
              End-to-End Safeguards
            </p>
            <h2
              id="security-architecture"
              className="text-3xl font-medium tracking-tight md:text-4xl"
            >
              Six layers protecting buyers and sellers.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SECURITY_PILLARS.map(({ Icon, title, detail }) => (
              <div key={title} className="bg-surface space-y-4 rounded-3xl p-7">
                <div className="bg-background text-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-foreground text-base font-medium tracking-tight">{title}</h3>
                  <p className="text-muted text-xs leading-relaxed">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Escrow Lifecycle */}
        <section className="space-y-8" aria-labelledby="escrow-lifecycle">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-red-600 dark:text-red-400">
              Escrow Lifecycle
            </p>
            <h2 id="escrow-lifecycle" className="text-3xl font-medium tracking-tight md:text-4xl">
              From checkout to verified settlement.
            </h2>
          </div>

          <div className="bg-surface rounded-3xl p-6 sm:p-10">
            <EscrowFlowSvg />
          </div>
        </section>

        {/* Supported Payment Rails & Fee Clarity */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-label="Payment methods">
          <div className="bg-surface space-y-6 rounded-3xl p-7 lg:col-span-7">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-5 w-5 text-red-600 dark:text-red-400" />
              <h2 className="text-xl font-medium tracking-tight">Supported Payment Methods</h2>
            </div>

            <div className="space-y-3">
              {PAYMENT_METHODS.map((m) => (
                <div
                  key={m.name}
                  className="bg-background flex items-start gap-3 rounded-2xl px-4 py-3.5"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <p className="text-foreground text-sm font-medium">{m.name}</p>
                    <p className="text-muted text-xs">{m.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-surface flex flex-col justify-between gap-6 rounded-3xl p-7 lg:col-span-5">
            <div className="space-y-4">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
                Zero Hidden Charges
              </p>
              <h2 className="text-xl font-medium tracking-tight">Transparent GH₵ Pricing</h2>
              <ul className="text-muted space-y-2.5 text-xs leading-relaxed">
                <li>
                  • <strong className="text-foreground">Buyers:</strong> GH₵ 0 escrow or platform
                  surcharge at checkout.
                </li>
                <li>
                  • <strong className="text-foreground">Sellers:</strong> Flat 4% all-in fee on
                  completed sales (includes Paystack’s 1.95% collection fee).
                </li>
                <li>
                  • <strong className="text-foreground">Payout transfers:</strong> Standard Paystack
                  transfer fees (GH₵ 1 to MoMo, GH₵ 8 to bank) on settlement.
                </li>
                <li>
                  • <strong className="text-foreground">Always stay on Verndly:</strong> Never send
                  direct off-platform MoMo transfers — only orders paid through Verndly checkout are
                  covered by 3-day escrow.
                </li>
              </ul>
            </div>

            <Link
              href="/returns"
              className="text-foreground inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
            >
              View Returns &amp; Refunds Policy
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>

        {/* FAQ */}
        <section className="space-y-8" aria-labelledby="payment-security-faq">
          <h2 id="payment-security-faq" className="text-2xl font-medium tracking-tight md:text-3xl">
            Payment security FAQ
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {SECURITY_FAQS.map((faq) => (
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
