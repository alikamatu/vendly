'use client';

import React from 'react';
import { BadgePercent } from 'lucide-react';
import { formatCurrencySymbol } from '@/lib/currency';
import StockBadge from './StockBadge';

interface PriceBlockProps {
  price: string | number;
  originalPrice?: string | number | null;
  currency?: string;
  quantityAvailable?: number;
}

export default function PriceBlock({
  price,
  originalPrice,
  currency = 'GH₵',
  quantityAvailable,
}: PriceBlockProps) {
  const displayCurrency = formatCurrencySymbol(currency);
  const cur = Number(price);
  const orig = originalPrice != null ? Number(originalPrice) : null;
  const hasDiscount =
    orig != null && Number.isFinite(orig) && Number.isFinite(cur) && orig > cur && orig > 0;
  const pct = hasDiscount ? Math.round(((orig! - cur) / orig!) * 100) : null;
  const savings = hasDiscount ? orig! - cur : 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-3xl font-medium tabular-nums text-red-500 md:text-4xl">
          {displayCurrency}
          {cur.toLocaleString()}
        </span>
        {hasDiscount && (
          <>
            <span className="text-muted-foreground text-lg tabular-nums line-through">
              {displayCurrency}
              {orig!.toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-emerald-600">
              <BadgePercent className="h-3 w-3" />−{pct}%
            </span>
          </>
        )}
        <StockBadge quantity={quantityAvailable} />
      </div>
      {hasDiscount && (
        <p className="text-[11px] font-normal text-emerald-600">
          You save {displayCurrency}
          {savings.toLocaleString()}
        </p>
      )}
    </div>
  );
}
