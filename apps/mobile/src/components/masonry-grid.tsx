import React, { useMemo } from 'react';
import { View } from 'react-native';

import { ProductCard } from '@/components/product-card';
import type { Product } from '@/lib/api';
import { ratioFor } from '@/lib/image-ratio';

/**
 * Two-column masonry, matching the web's `columns-2 gap-4` product grid,
 * passing global stagger index so cards cascade smoothly on mount.
 */
export function MasonryGrid({
  products,
  gap = 12,
  columns = 2,
}: {
  products: Product[];
  gap?: number;
  columns?: number;
}) {
  const cols = useMemo(() => {
    const buckets: { product: Product; index: number }[][] = Array.from(
      { length: columns },
      () => [],
    );
    const heights = new Array(columns).fill(0);
    products.forEach((p, index) => {
      const h = ratioFor(p.image_urls?.[0], p.id) + 0.35;
      let target = 0;
      for (let c = 1; c < columns; c++) if (heights[c] < heights[target]) target = c;
      buckets[target]!.push({ product: p, index });
      heights[target] += h;
    });
    return buckets;
  }, [products, columns]);

  return (
    <View style={{ flexDirection: 'row', gap }}>
      {cols.map((col, i) => (
        <View key={i} style={{ flex: 1, gap: 18 }}>
          {col.map(({ product, index }) => (
            <ProductCard key={product.id} product={product} index={index} />
          ))}
        </View>
      ))}
    </View>
  );
}
