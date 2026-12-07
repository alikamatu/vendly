'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Mail,
  Send,
  Phone,
  MessageSquare,
  MapPin,
  Clock,
  ShieldCheck,
  Truck,
  Percent,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Globe,
  Download,
} from 'lucide-react';
import { contactApi } from '@/lib/api/contact';
import { SUPPORT_CONTACT } from '@/lib/contact';
import { COVERAGE_COPY } from '@/lib/copy/coverage';
import { ESCROW_AND_FEE_COPY } from '@/lib/copy/escrow-and-fees';
import Spinner from '@/components/ui/Spinner';
import VerndlyAiIcon from '@/components/ai/VerndlyAiIcon';
import { openVerndlyAi } from '@/lib/ai/open-verndly-ai';

interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
  onClick?: () => void;
}

const SHOP_LINKS: FooterLink[] = [
  { label: 'Ask Verndly AI', href: '#verndly-ai', onClick: () => openVerndlyAi() },
  { label: 'Shop', href: '/products' },
  { label: 'Categories', href: '/categories' },
  { label: 'Verified Stores', href: '/stores' },
  { label: 'Top Deals', href: '/products?has_discount=1' },
  { label: 'Safe Shopping Guide', href: '/blog/how-to-shop-online-safely-in-ghana' },
];

const SELL_LINKS: FooterLink[] = [
  { label: 'Sell on Verndly', href: '/sell' },
  { label: 'Seller Fee Comparison', href: '/blog/ghana-marketplace-seller-fees-vs-verndly' },
  { label: 'Seller Verification', href: '/seller-verification' },
];

const SUPPORT_LINKS: FooterLink[] = [
  { label: 'How It Works', href: '/how-it-works' },
  { label: 'Buyer Protection', href: '/buyer-protection' },
  { label: 'Blog & Guides', href: '/blog' },
  { label: 'Help Center', href: '/help' },
  { label: 'FAQ', href: '/faq' },
  { label: 'Shipping & Rates', href: '/shipping' },
  { label: 'Contact Us', href: '/contact' },
];

const LEGAL_LINKS: FooterLink[] = [
  { label: 'Terms of Service', href: '/terms' },
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Returns & Refunds', href: '/returns' },
  { label: 'Shipping Policy', href: '/shipping' },
  { label: 'Payment Security', href: '/payment-security' },
];

const SOCIALS = [
  {
    label: 'WhatsApp',
    href: 'https://wa.me/233534065652?text=Hello%20Verndly%20Support',
    Icon: MessageSquare,
  },
];

const TRUST_METRICS = [
  {
    Icon: ShieldCheck,
    title: 'Escrow Protection',
    desc: ESCROW_AND_FEE_COPY.escrowTrustBarDesc,
  },
  {
    Icon: Percent,
    title: 'Zero Buyer Surcharges',
    desc: 'No hidden checkout fees for buyers, free store setup for sellers',
  },
  {
    Icon: UserCheck,
    title: 'Verified Merchants',
    desc: 'Every young entrepreneur vetted and verified',
  },
  {
    Icon: Truck,
    title: COVERAGE_COPY.footerTrustTitle,
    desc: COVERAGE_COPY.footerTrustDesc,
  },
];

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-border bg-surface/30 text-foreground border-t">
      <div className="border-border/60 bg-surface/20 border-b">
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST_METRICS.map(({ Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3">
                <div className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-foreground text-xs font-semibold tracking-tight">{title}</h4>
                  <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-12 md:px-8 md:py-16">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-6 lg:col-span-5">
            <div className="space-y-3">
              <Link href="/" className="group inline-flex min-h-[36px] items-center gap-2.5 py-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logos/verndly.png"
                  alt=""
                  width={32}
                  height={32}
                  loading="lazy"
                  decoding="async"
                  className="h-8 w-8 object-contain transition-transform group-hover:scale-105"
                />
                <span className="text-foreground text-lg font-bold uppercase tracking-tight">
                  Verndly
                </span>
              </Link>
              <p className="text-muted-foreground max-w-md text-xs leading-relaxed">
                {COVERAGE_COPY.footerBrandSummary}
              </p>
              <button
                type="button"
                onClick={() => openVerndlyAi()}
                className="bg-surface text-foreground hover:bg-foreground hover:text-background inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors"
              >
                <VerndlyAiIcon size={17} />
                <span>Ask Verndly AI</span>
                <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
              </button>
            </div>

            <div className="border-border/70 bg-surface/50 space-y-4 rounded-2xl border p-5">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                  Direct Support &amp; Administration
                </span>
                <span className="bg-emerald-500/12 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600 dark:bg-emerald-400" />
                  Active Support
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <a
                  href={SUPPORT_CONTACT.whatsappSupportHref}
                  target="_blank"
                  rel="noreferrer"
                  className="border-border/60 bg-background/60 hover:bg-background text-foreground group flex items-center gap-2.5 rounded-xl border p-2.5 transition-all hover:border-emerald-500/40"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-foreground truncate text-[11px] font-medium leading-none">
                      {SUPPORT_CONTACT.phoneDisplay}
                    </p>
                    <p className="text-muted-foreground mt-1 text-[10px] transition-colors group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                      WhatsApp Direct
                    </p>
                  </div>
                </a>

                <a
                  href={SUPPORT_CONTACT.phoneHref}
                  className="border-border/60 bg-background/60 hover:bg-background hover:border-primary/40 text-foreground group flex items-center gap-2.5 rounded-xl border p-2.5 transition-all"
                >
                  <div className="bg-primary/10 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
                    <Phone className="text-primary h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-foreground truncate text-[11px] font-medium leading-none">
                      {SUPPORT_CONTACT.phoneDisplay}
                    </p>
                    <p className="text-muted-foreground group-hover:text-primary mt-1 text-[10px] transition-colors">
                      Voice Calls
                    </p>
                  </div>
                </a>
              </div>

              <div className="border-border/40 space-y-2 border-t pt-3 text-xs">
                <a
                  href={SUPPORT_CONTACT.emailHref}
                  className="text-muted-foreground hover:text-primary group flex min-h-[36px] items-center justify-between py-1.5 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                    <span className="text-foreground text-xs font-medium">
                      {SUPPORT_CONTACT.email}
                    </span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
                </a>

                <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-1 text-[11px]">
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{SUPPORT_CONTACT.hours}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span>{SUPPORT_CONTACT.location}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              {SOCIALS.map(({ Icon, href, label }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={label}
                  className="border-border/70 bg-surface text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 flex h-10 w-10 items-center justify-center rounded-xl border transition-all"
                  title={label}
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 sm:gap-8 lg:col-span-4">
            <LinkColumn title="Marketplace" links={SHOP_LINKS} />
            <LinkColumn title="Sellers" links={SELL_LINKS} />
            <div className="col-span-2 space-y-6 sm:col-span-1">
              <LinkColumn title="Support" links={SUPPORT_LINKS} />
              <LinkColumn title="Legal" links={LEGAL_LINKS} />
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="border-border/80 bg-surface/60 space-y-4 rounded-3xl border p-6">
              <div className="space-y-1">
                <span className="text-primary text-[10px] font-semibold uppercase tracking-wider">
                  Marketplace Updates
                </span>
                <h3 className="text-foreground text-sm font-bold">Stay Ahead in Business</h3>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  Get curated product drops, seller tips, and verified vendor highlights.
                </p>
              </div>

              <NewsletterSubscriptionForm />
            </div>
          </div>
        </div>
      </div>

      <div className="border-border/60 bg-surface/50 border-t">
        <div className="text-muted-foreground mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-5 text-xs sm:flex-row md:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center sm:justify-start sm:text-left">
            <span>© {currentYear} Verndly Technologies. All rights reserved.</span>
            <span className="text-border hidden sm:inline">•</span>
            <Link
              href="/privacy"
              className="hover:text-primary inline-flex min-h-[32px] items-center px-1 py-1.5 transition-colors"
            >
              Privacy Policy
            </Link>
            <span className="text-border">•</span>
            <Link
              href="/terms"
              className="hover:text-primary inline-flex min-h-[32px] items-center px-1 py-1.5 transition-colors"
            >
              Terms of Service
            </Link>
            <span className="text-border">•</span>
            <Link
              href="/contact"
              className="hover:text-primary inline-flex min-h-[32px] items-center px-1 py-1.5 transition-colors"
            >
              Contact Support
            </Link>
            <span className="text-border">•</span>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('open-pwa-install'));
                }
              }}
              className="hover:text-primary inline-flex min-h-[32px] cursor-pointer items-center gap-1 px-1 py-1.5 font-medium transition-colors"
            >
              <Download className="h-3 w-3 text-amber-500" />
              <span>Install App</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span className="text-foreground/80 inline-flex items-center gap-1.5 font-medium">
              <Globe className="text-primary h-3.5 w-3.5" />
              Ghana · GH₵ · English
            </span>
            <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
              Secured by Paystack &amp; Escrow
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

function LinkColumn({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div className="space-y-2">
      <h4 className="text-foreground text-[11px] font-bold uppercase tracking-wider">{title}</h4>
      <ul className="space-y-1">
        {links.map((link) => (
          <li key={link.href + link.label}>
            {link.onClick ? (
              <button
                type="button"
                onClick={link.onClick}
                className="text-muted-foreground hover:text-primary inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 py-1.5 text-xs transition-colors"
              >
                <VerndlyAiIcon size={14} animated={false} />
                <span>{link.label}</span>
              </button>
            ) : (
              <Link
                href={link.href}
                className="text-muted-foreground hover:text-primary inline-flex min-h-[32px] items-center gap-1 py-1.5 text-xs transition-colors"
              >
                <span>{link.label}</span>
                {link.external && <ArrowUpRight className="h-3 w-3 opacity-60" />}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewsletterSubscriptionForm() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    status?: string;
    message: string;
  } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const validateEmail = (val: string) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setValidationError(null);
    const trimmed = email.trim();

    if (!trimmed) {
      setValidationError('Please enter your email address.');
      return;
    }

    if (!validateEmail(trimmed)) {
      setValidationError('Please enter a valid email address.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await contactApi.subscribeNewsletter(trimmed);

      const isExisting = res?.status === 'already_subscribed';
      setResult({
        success: true,
        status: res?.status,
        message: isExisting
          ? 'You are already subscribed to Verndly updates.'
          : 'Subscription confirmed. Thank you for joining.',
      });
      setEmail('');
    } catch (err: any) {
      setResult({
        success: false,
        message:
          err?.response?.data?.message || 'Unable to subscribe right now. Please try again later.',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  if (result?.success) {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1 text-xs">
            <p className="font-semibold">{result.message}</p>
            <p className="text-muted-foreground text-[11px] leading-normal">
              {result.status === 'already_subscribed'
                ? 'Your email is currently active on our subscriber list.'
                : 'You will receive updates, product drops, and verified seller highlights.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setResult(null)}
          className="text-primary text-[11px] font-medium hover:underline"
        >
          Subscribe another email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <div className="space-y-2">
        <label htmlFor="footer-newsletter-email" className="sr-only">
          Email address
        </label>
        <div className="relative">
          <Mail className="text-muted-foreground pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
          <input
            id="footer-newsletter-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (validationError) setValidationError(null);
              if (result) setResult(null);
            }}
            disabled={isSubmitting}
            className={`bg-background text-foreground placeholder:text-muted-foreground focus:ring-primary/20 h-11 w-full rounded-xl border pl-10 pr-4 text-xs outline-none transition-all focus:ring-2 ${
              validationError || result?.success === false ? 'border-red-500/60' : 'border-border'
            }`}
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="bg-primary text-primary-foreground flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-xs font-semibold shadow-sm transition-all hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {isSubmitting ? (
            <>
              <Spinner size="xs" />
              <span>Subscribing...</span>
            </>
          ) : (
            <>
              <span>Subscribe to Updates</span>
              <Send className="h-3.5 w-3.5" />
            </>
          )}
        </button>
        {validationError && (
          <p className="flex items-center gap-1 pt-0.5 text-[11px] font-medium text-red-500">
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span>{validationError}</span>
          </p>
        )}

        {result && !result.success && (
          <p className="flex items-center gap-1 pt-0.5 text-[11px] font-medium text-red-500">
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span>{result.message}</span>
          </p>
        )}
      </div>

      <p className="text-muted-foreground text-[11px] leading-snug">
        We respect your privacy. No spam. You can unsubscribe at any time.
      </p>
    </form>
  );
}
