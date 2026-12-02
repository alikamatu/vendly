'use client';

import React from 'react';
import { ArrowRight } from 'lucide-react';
import BrandLogo from './BrandLogo';
import ProductRail from './ProductRail';
import type { BrandBucket } from '@/lib/home/brand-grouping';

interface BrandSectionProps {
  brand: BrandBucket;
  rank: number;
  onViewAll: (brandName: string) => void;
}

function BrandSection({ brand, rank, onViewAll }: BrandSectionProps) {
  return (
    <section
      className="space-y-6 [contain-intrinsic-size:1px_460px] [content-visibility:auto]"
      aria-labelledby={`brand-${brand.id}`}
    >
      <header className="border-border/40 flex flex-col justify-between gap-4 border-b pb-4 md:flex-row md:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <BrandLogo name={brand.name} src={brand.logoUrl} />
          <div className="min-w-0 space-y-1">
            <h3
              id={`brand-${brand.id}`}
              className="text-foreground truncate text-base font-medium uppercase tracking-wider md:text-lg"
            >
              {brand.name}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-primary bg-primary/10 border-primary/20 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-normal uppercase tracking-wider">
                {brand.totalCount} {brand.totalCount === 1 ? 'Product' : 'Products'}
              </span>
              <span className="text-muted-foreground text-[10px] font-medium">
                Top Rank #{rank}
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={() => onViewAll(brand.name)}
          className="border-border hover:bg-primary/10 hover:border-primary/30 text-foreground group/cta inline-flex items-center gap-2 self-start whitespace-nowrap rounded-full border bg-[var(--color-surface,theme(colors.muted.DEFAULT))] px-4 py-2 text-xs font-normal transition-all md:self-auto md:px-5 md:py-2.5"
          aria-label={`View all ${brand.name} products`}
        >
          <span>View all {brand.name}</span>
          <ArrowRight className="text-primary h-3.5 w-3.5 transition-transform group-hover/cta:translate-x-1" />
        </button>
      </header>

      <ProductRail products={brand.products} label={brand.name} />
    </section>
  );
}

export default React.memo(BrandSection);
