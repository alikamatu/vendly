import HomeView from '@/components/home/HomeView';
import { buildMetadata } from '@/lib/seo';
import ItemListJsonLd from '@/components/seo/ItemListJsonLd';
import {
  fetchBrandsServer,
  fetchCategoriesServer,
  fetchHomeProductsServer,
  fetchSellerExperienceReviewsServer,
  fetchTopProVendorsServer,
  fetchTopSellingCategoriesServer,
} from '@/lib/server-api';
import SellerExperienceJsonLd from '@/components/seo/SellerExperienceJsonLd';
import { filterRailProducts } from '@/lib/product-visibility';
import { getProductPath } from '@/lib/product-slug';

export const metadata = buildMetadata({
  title: 'Verndly — Ghana’s AI-Native Marketplace for Verified Stores',
  description:
    'Shop verified independent stores in Ghana with Verndly AI, or launch your online storefront in minutes with zero monthly rent and 3-day Paystack escrow.',
  path: '/',
  keywords: [
    'Ghana marketplace',
    'Verndly AI',
    'AI shopping Ghana',
    'online shopping Ghana',
    'buy online Accra',
    'independent stores Ghana',
    'verified sellers Ghana',
    'Paystack escrow shopping',
    'verified seller reviews Ghana',
    'Verndly',
  ],
});

export const revalidate = 300;

/**
 * Strip heavy unused fields (full descriptions, variant matrices, seller policies)
 * before serializing server data into the RSC HTML payload so the initial HTML
 * document stays lean and fast on mobile connections.
 */
function slimProduct(p: any) {
  const sub =
    typeof p?.attributes?.subcategory === 'string' && p.attributes.subcategory.trim()
      ? p.attributes.subcategory.trim()
      : null;
  return {
    id: String(p.id),
    slug: p.slug ?? undefined,
    title: String(p.title ?? ''),
    price: String(p.price ?? '0'),
    original_price: p.original_price ?? null,
    currency: p.currency ?? 'GHS',
    quantity_available: p.quantity_available ?? null,
    status: p.status ?? 'active',
    category: p.category ?? undefined,
    brand: p.brand ?? null,
    is_featured: Boolean(p.is_featured),
    created_at: p.created_at ?? undefined,
    image_urls: Array.isArray(p.image_urls) ? p.image_urls.slice(0, 1) : [],
    video_url: p.video_url ?? null,
    attributes: sub ? { subcategory: sub } : null,
    seller: p.seller
      ? {
          store_name: p.seller.store_name ?? '',
          logo_url: p.seller.logo_url ?? undefined,
          store_link: p.seller.store_link ?? '',
          is_verified: p.seller.is_verified,
          is_seller_verified: p.seller.is_seller_verified,
          is_shop_open: p.seller.is_shop_open,
          can_receive_orders: p.seller.can_receive_orders,
        }
      : { store_name: 'Verndly Seller', store_link: '' },
  };
}

function slimCategory(c: any) {
  return {
    id: c.id ?? undefined,
    name: String(c.name ?? ''),
    description: typeof c.description === 'string' ? c.description.slice(0, 140) : null,
    image_url: c.image_url ?? null,
  };
}

function slimBrand(b: any) {
  return {
    id: b.id ?? undefined,
    name: String(b.name ?? ''),
    image_url: b.image_url ?? null,
    category_id: b.category_id ?? undefined,
  };
}

function slimVendor(v: any) {
  return {
    id: String(v.id ?? v.store_link ?? ''),
    store_name: String(v.store_name ?? ''),
    store_link: String(v.store_link ?? ''),
    logo_url: v.logo_url ?? null,
    is_pro: Boolean(v.is_pro),
    is_verified: Boolean(v.is_verified),
    is_shop_open: v.is_shop_open !== false,
  };
}

function slimTopSellingCategory(c: any, idx: number) {
  return {
    id: c.id ?? c.name,
    rank: c.rank ?? idx + 1,
    name: String(c.name ?? ''),
    image_url: c.image_url ?? null,
    units_sold: Number(c.units_sold ?? 0),
    product_count: Number(c.product_count ?? 0),
    // Only top 2 categories render inline product grids on the homepage;
    // the remaining categories display count/rank chips in the top rail.
    products: idx < 2 && Array.isArray(c.products) ? c.products.slice(0, 6).map(slimProduct) : [],
  };
}

export default async function HomePage() {
  const [rawProducts, rawCategories, rawBrands, rawTopProVendors, rawTopSelling, sellerExperience] =
    await Promise.all([
      fetchHomeProductsServer(24),
      fetchCategoriesServer(),
      fetchBrandsServer(),
      fetchTopProVendorsServer(6),
      fetchTopSellingCategoriesServer(10, 6),
      fetchSellerExperienceReviewsServer(),
    ]);

  const products = rawProducts.map(slimProduct);
  const categories = rawCategories.map(slimCategory);
  const brands = rawBrands.slice(0, 16).map(slimBrand);
  const topProVendors = rawTopProVendors.map(slimVendor);
  const topSellingCategories = rawTopSelling.map(slimTopSellingCategory);
  const slimSellerExperience = {
    ...sellerExperience,
    reviews: Array.isArray(sellerExperience.reviews) ? sellerExperience.reviews.slice(0, 6) : [],
  };

  const inStockProducts = filterRailProducts(products);
  const topProducts = inStockProducts.slice(0, 10);

  return (
    <>
      {topProducts.length > 0 && (
        <ItemListJsonLd
          name="Top Featured Products on Verndly"
          description="Trending and featured products from verified independent stores across Ghana."
          items={topProducts.map((p) => ({
            id: p.id,
            name: p.title,
            url: getProductPath(p),
            image: p.image_urls[0] || null,
            price: p.price,
            currency: p.currency || 'GHS',
          }))}
        />
      )}
      <SellerExperienceJsonLd experience={slimSellerExperience} />
      <HomeView
        sellerExperience={slimSellerExperience}
        initialData={{
          products,
          categories,
          brands,
          topProVendors: topProVendors as any,
          topSellingCategories: topSellingCategories as any,
        }}
      />
    </>
  );
}
