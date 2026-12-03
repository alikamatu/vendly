import { Suspense } from 'react';
import ProductsBrowser from '@/components/products-browser/ProductsBrowser';
import PageSkeleton from '@/components/ui/PageSkeleton';
import { buildMetadata } from '@/lib/seo';
import BreadcrumbJsonLd from '@/components/seo/BreadcrumbJsonLd';
import ItemListJsonLd from '@/components/seo/ItemListJsonLd';
import { isBrandAllowedPublicly } from '@/lib/brand-guard';
import { getProductPath } from '@/lib/product-slug';
import {
  fetchBrandsServer,
  fetchBrowseProductsServer,
  fetchCategoriesServer,
} from '@/lib/server-api';

export const revalidate = 300;

export const metadata = buildMetadata({
  title: 'Shop',
  description:
    'Browse, filter and search verified products from independent sellers in Accra on Verndly Ghana. Every order is protected by 3-day Paystack escrow.',
  path: '/products',
  keywords: ['shop', 'buy online ghana', 'Ghana products', 'verified marketplace'],
});

export default async function ProductsPage() {
  const [browseRes, categories, brandsRaw] = await Promise.all([
    fetchBrowseProductsServer({ page: 1, limit: 24 }),
    fetchCategoriesServer(),
    fetchBrandsServer<any[]>(),
  ]);

  const brands = Array.from(
    new Set(
      (Array.isArray(brandsRaw) ? brandsRaw : [])
        .map((b: any) => b?.name)
        .filter((name: any) => Boolean(name) && isBrandAllowedPublicly(name)),
    ),
  ) as string[];

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', path: '/' },
          { name: 'Shop', path: '/products' },
        ]}
      />
      {browseRes.data.length > 0 && (
        <ItemListJsonLd
          name="All Verified Products on Verndly"
          description="Curated marketplace listings from verified independent Ghanaian stores."
          items={browseRes.data.map((p: any) => ({
            id: String(p.id),
            name: p.title,
            url: getProductPath(p),
            image: p.image_urls?.[0] || null,
            price: p.price,
            currency: p.currency || 'GHS',
            description: p.description,
          }))}
        />
      )}
      <Suspense fallback={<PageSkeleton />}>
        <ProductsBrowser
          initialData={browseRes}
          initialCategories={categories}
          initialBrands={brands}
        />
      </Suspense>
    </>
  );
}
