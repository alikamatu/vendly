import type { ProductVariant } from '@/lib/api';

const SWATCH_HEX: Record<string, string> = {
  black: '#171717',
  white: '#f4f4f5',
  blue: '#2563eb',
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#eab308',
  brown: '#92400e',
  grey: '#6b7280',
  gray: '#6b7280',
  pink: '#ec4899',
  beige: '#d6c4a8',
  navy: '#1e3a8a',
  orange: '#ea580c',
  purple: '#7c3aed',
  gold: '#d4a017',
  silver: '#c0c0c0',
  cream: '#f5efe6',
  maroon: '#7f1d1d',
  olive: '#4d7c0f',
  teal: '#0d9488',
  charcoal: '#374151',
  tan: '#c29b6c',
};

export function swatchHex(name: string): string | null {
  const key = name.trim().toLowerCase();
  return SWATCH_HEX[key] ?? null;
}

export function isMulticolour(name: string): boolean {
  const key = name.trim().toLowerCase();
  return key === 'multicolour' || key === 'multicolor' || key === 'multi';
}

export function normalizeChoiceVariants(raw: unknown): ProductVariant[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row: any) => row && typeof row === 'object' && row.is_active !== false)
    .map((row: any) => {
      const attributes: Record<string, string> = {};
      const source = row.attributes && typeof row.attributes === 'object' ? row.attributes : {};
      for (const [key, value] of Object.entries(source)) {
        if (value == null || typeof value === 'object') continue;
        const text = String(value).trim();
        if (text) attributes[key] = text;
      }
      if (row.size_label && !attributes.size && !attributes.Size) {
        attributes.size = String(row.size_label).trim();
      }
      return {
        id: String(row.id),
        sku: row.sku ?? null,
        size_label: row.size_label ?? null,
        attributes,
        price: row.price != null ? String(row.price) : null,
        quantity_available: Number(row.quantity_available) || 0,
        image_url: row.image_url ?? null,
        is_active: true,
      };
    });
}

export function variantAxes(variants: ProductVariant[]) {
  const axisSet = new Map<string, Set<string>>();
  for (const variant of variants) {
    for (const [key, value] of Object.entries(variant.attributes || {})) {
      if (value == null || String(value).trim() === '') continue;
      if (!axisSet.has(key)) axisSet.set(key, new Set());
      axisSet.get(key)!.add(String(value));
    }
  }
  return Array.from(axisSet.entries()).map(([key, set]) => ({
    key,
    values: Array.from(set),
  }));
}

export function offeredColours(input: {
  attributes?: Record<string, unknown> | null;
  variants?: ProductVariant[];
}): string[] {
  const fromVariants = new Set<string>();
  for (const variant of input.variants || []) {
    const colour =
      variant.attributes?.colour ||
      variant.attributes?.color ||
      variant.attributes?.Colour ||
      variant.attributes?.Color;
    if (colour) fromVariants.add(colour);
  }
  if (fromVariants.size > 0) return Array.from(fromVariants);

  const raw = input.attributes?.colour ?? input.attributes?.color;
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function needsVariantChoice(
  variants: ProductVariant[],
  attributes?: Record<string, unknown> | null,
): boolean {
  return variantAxes(variants).length > 0 || offeredColours({ attributes, variants }).length > 1;
}

export function matchVariant(
  variants: ProductVariant[],
  selected: Record<string, string>,
): ProductVariant | null {
  if (!variants.length) return null;
  const entries = Object.entries(selected).filter(([, v]) => Boolean(v));
  if (entries.length === 0) return variants[0] ?? null;
  return variants.find((v) => entries.every(([k, val]) => v.attributes?.[k] === val)) ?? null;
}
