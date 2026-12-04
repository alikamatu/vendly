'use client';

import React from 'react';
import Link from 'next/link';
import { Crown } from 'lucide-react';
import { cloudinaryImage } from '@/lib/cloudinary-url';
import type { TopProVendor } from '@/lib/api/store';

interface VendorCardProps {
  vendor: TopProVendor;
  rank?: number;
}

function VendorCard({ vendor }: VendorCardProps) {
  const [logoError, setLogoError] = React.useState(false);
  const optimizedLogo = vendor.logo_url ? cloudinaryImage(vendor.logo_url, 192, 192) : null;

  return (
    <Link
      href={`/s/${vendor.store_link}`}
      className="group block h-full"
      aria-label={`Visit ${vendor.store_name} store`}
    >
      <div className="hover:border-[var(--color-accent)]/40 flex h-full flex-col items-center justify-center gap-4 transition-transform duration-200 hover:-translate-y-1">
        <div className="relative">
          <div className="h-24 w-24 overflow-hidden rounded-full border-4 border-[var(--color-background)] bg-[var(--color-background)] shadow-sm">
            {optimizedLogo && !logoError ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={optimizedLogo}
                alt={vendor.store_name}
                width={96}
                height={96}
                loading="lazy"
                decoding="async"
                onError={() => setLogoError(true)}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-red-600/10 text-xl font-bold uppercase text-red-700 dark:text-red-400">
                {vendor.store_name.slice(0, 2)}
              </div>
            )}
          </div>
          {/* Pro Badge — red-700 for WCAG AA/AAA contrast with white text */}
          <div className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border-2 border-[var(--color-surface)] bg-red-700 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
            <Crown size={12} strokeWidth={3} aria-hidden="true" />
            PRO
          </div>
        </div>

        <div className="mt-2 w-full text-center">
          <p className="truncate px-2 text-sm font-semibold tracking-tight text-[var(--color-foreground)]">
            {vendor.store_name}
          </p>
          {vendor.is_shop_open === false && (
            <span className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-semibold text-amber-800 dark:text-amber-300">
              Temporarily closed
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default React.memo(VendorCard);
