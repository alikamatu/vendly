import type { Brand, Product } from './api/types';
import { DEFAULT_CURRENCY } from './config';

export function formatPrice(value: string | number | null | undefined, currency?: string) {
  const n = Number(value ?? 0);
  const code = currency?.trim().toUpperCase();
  const symbol =
    !code || code === 'GHS' || code === 'GHC' || code === 'GH₵' || code === '₵'
      ? DEFAULT_CURRENCY
      : `${currency} `;
  return `${symbol}${(isNaN(n) ? 0 : n).toLocaleString('en-GH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function discountPercent(price: string | number, original?: string | number | null) {
  const p = Number(price);
  const o = Number(original ?? 0);
  if (!Number.isFinite(o) || !Number.isFinite(p) || o <= p || o <= 0) return 0;
  return Math.round(((o - p) / o) * 100);
}

export function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('en-GH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function shortOrderId(id: string) {
  return id.slice(-8).toUpperCase();
}

export function humanizeStatus(status: string) {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Digits only, at most 10. +233 / 233 prefixes fold into the local 0XXXXXXXXX form. */
export function sanitizePhoneInput(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('+233')) cleaned = `0${cleaned.slice(4)}`;
  else if (cleaned.startsWith('233')) cleaned = `0${cleaned.slice(3)}`;
  return cleaned.replace(/\D/g, '').slice(0, 10);
}

/** Ghana numbers: accepts 024..., +233..., 233...; returns local 0XXXXXXXXX or null. */
export function normalizeGhanaPhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '');
  let local = digits;
  if (local.startsWith('+233')) local = `0${local.slice(4)}`;
  else if (local.startsWith('233')) local = `0${local.slice(3)}`;
  else if (!local.startsWith('0') && local.length === 9) local = `0${local}`;
  return /^0\d{9}$/.test(local) ? local : null;
}

export const PASSWORD_RULE = /((?=.*\d)|(?=.*\W+))(?![.\n])(?=.*[A-Z])(?=.*[a-z]).*$/;

/** Curated Unsplash photo used when a category has no custom image_url. */
export function resolveCategoryImage(name: string, customUrl?: string | null): string {
  if (customUrl) return customUrl;
  const n = name.toLowerCase();
  if (n.match(/gaming|playstation|xbox|nintendo|console/))
    return 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?w=600&auto=format&fit=crop&q=80';
  if (n.match(/computing|computer|laptop|desktop/))
    return 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=600&auto=format&fit=crop&q=80';
  if (n.match(/appliance|fridge|washer|cooker/))
    return 'https://images.unsplash.com/photo-1556911220-bff31c812dba?w=600&auto=format&fit=crop&q=80';
  if (n.match(/electronic|phone|gadget|tech|device/))
    return 'https://images.unsplash.com/photo-1498049794561-7780e7231661?w=600&auto=format&fit=crop&q=80';
  if (n.match(/jewelry|jewellery|watch/))
    return 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&auto=format&fit=crop&q=80';
  if (n.match(/luggage|travel|suitcase/))
    return 'https://images.unsplash.com/photo-1565026057447-bc90a3dceb87?w=600&auto=format&fit=crop&q=80';
  if (n.match(/cloth|wear|fashion|shoe|bag|apparel/))
    return 'https://images.unsplash.com/photo-1483985988355-763728e1935b?w=600&auto=format&fit=crop&q=80';
  if (n.match(/cosmetic|beauty|care|perfume|makeup|skincare/))
    return 'https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=600&auto=format&fit=crop&q=80';
  if (n.match(/garden|patio|lawn/))
    return 'https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=600&auto=format&fit=crop&q=80';
  if (n.match(/home|kitchen|furniture|decor|living/))
    return 'https://images.unsplash.com/photo-1524758631624-e2822e304c36?w=600&auto=format&fit=crop&q=80';
  if (n.match(/health|wellness|medical|pharma/))
    return 'https://images.unsplash.com/photo-1505751172876-fa1923c5c528?w=600&auto=format&fit=crop&q=80';
  if (n.match(/sport|outdoor|fitness|gym/))
    return 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=600&auto=format&fit=crop&q=80';
  if (n.match(/food|drink|snack|grocery|meal|beverage/))
    return 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=600&auto=format&fit=crop&q=80';
  if (n.match(/baby|kid|infant|toddler/))
    return 'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?w=600&auto=format&fit=crop&q=80';
  if (n.match(/book|study|education|stationery|note/))
    return 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=600&auto=format&fit=crop&q=80';
  if (n.match(/office|supplies/))
    return 'https://images.unsplash.com/photo-1497215842964-222b430dc094?w=600&auto=format&fit=crop&q=80';
  if (n.match(/toy|game/))
    return 'https://images.unsplash.com/photo-1558060370-d644479cb6f7?w=600&auto=format&fit=crop&q=80';
  if (n.match(/vehicle|auto|car|motor|part/))
    return 'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=600&auto=format&fit=crop&q=80';
  if (n.match(/art|craft|kente/))
    return 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=600&auto=format&fit=crop&q=80';
  if (n.match(/pet|dog|cat|animal/))
    return 'https://images.unsplash.com/photo-1548199973-03cce0bbc87b?w=600&auto=format&fit=crop&q=80';
  if (n.match(/tool|hardware|diy|construction/))
    return 'https://images.unsplash.com/photo-1504148455328-c376907d081c?w=600&auto=format&fit=crop&q=80';
  if (n.match(/music|instrument|studio|dj/))
    return 'https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=600&auto=format&fit=crop&q=80';
  if (n.match(/gift|hamper|flower|party/))
    return 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=600&auto=format&fit=crop&q=80';
  if (n.match(/agriculture|farming|farm|poultry/))
    return 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=600&auto=format&fit=crop&q=80';
  if (n.match(/service|job|gig|tutoring/))
    return 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=600&auto=format&fit=crop&q=80';
  return 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80';
}

export interface BrandBucket {
  id: string;
  name: string;
  brand: string;
  rank: number;
  logoUrl: string | null;
  totalCount: number;
  products: Product[];
}

export function groupByBrand(
  products: Product[],
  brandRefsOrMinCount: Brand[] | number = [],
  optsOrMaxProducts: { productsLimit?: number; brandsLimit?: number } | number = {},
): BrandBucket[] {
  const brandRefs = Array.isArray(brandRefsOrMinCount) ? brandRefsOrMinCount : [];
  const minCount = typeof brandRefsOrMinCount === 'number' ? brandRefsOrMinCount : 1;
  const productsLimit =
    typeof optsOrMaxProducts === 'number'
      ? optsOrMaxProducts
      : (optsOrMaxProducts.productsLimit ?? 10);
  const brandsLimit =
    typeof optsOrMaxProducts === 'number' ? undefined : optsOrMaxProducts.brandsLimit;

  const buckets = new Map<string, Product[]>();
  for (const p of products) {
    const name = (p.brand || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(p);
  }

  const refByName = new Map<string, Brand>();
  for (const b of brandRefs) refByName.set(b.name.toLowerCase(), b);

  const list: BrandBucket[] = [];
  for (const [key, items] of buckets) {
    if (items.length < minCount) continue;
    const name = items[0].brand || key;
    const ref = refByName.get(key);
    list.push({
      id: ref?.id ?? key,
      name,
      brand: name,
      rank: 0,
      logoUrl: ref?.image_url ?? null,
      totalCount: items.length,
      products: items.slice(0, productsLimit),
    });
  }

  list.sort((a, b) => b.totalCount - a.totalCount);
  const sliced = brandsLimit ? list.slice(0, brandsLimit) : list;
  return sliced.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

export function formatWhatsappUrl(phone?: string | null, message?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('0') && digits.length === 10) {
    digits = `233${digits.slice(1)}`;
  }
  if (digits.length < 9) return null;
  const qs = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${qs}`;
}
