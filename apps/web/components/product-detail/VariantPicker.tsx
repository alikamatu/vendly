'use client';

import React, { useMemo } from 'react';

export interface ProductVariant {
  id: string;
  sku?: string | null;
  attributes: Record<string, string>;
  price?: string | null;
  quantity_available: number;
  image_url?: string | null;
  is_active: boolean;
}

interface Props {
  variants: ProductVariant[];
  selected: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}

/**
 * Renders one row of swatches per attribute (e.g. Size, Color). Disables
 * combinations that don't exist or are out of stock, so the buyer can't pick
 * an invalid variant.
 */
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
    values: Array.from(set).sort(),
  }));
}

/** True when the buyer must pick size, colour, or another variant axis. */
export function needsVariantChoice(variants: ProductVariant[]) {
  return variantAxes(variants).length > 0;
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
      if (row.size_label && !attributes.size) attributes.size = String(row.size_label);
      return {
        id: String(row.id),
        sku: row.sku ?? null,
        attributes,
        price: row.price != null ? String(row.price) : null,
        quantity_available: Number(row.quantity_available) || 0,
        image_url: row.image_url ?? null,
        is_active: true,
      };
    });
}

export default function VariantPicker({ variants, selected, onChange }: Props) {
  const axes = useMemo(() => variantAxes(variants), [variants]);

  if (!variants.length || !axes.length) return null;

  const isAvailable = (axis: string, val: string) => {
    // A value is "available" if at least one variant matching the rest of
    // the current selection (other axes) + this value has stock.
    return variants.some((v) => {
      if (!v.is_active || v.quantity_available <= 0) return false;
      if (v.attributes[axis] !== val) return false;
      for (const a of axes) {
        if (a.key === axis) continue;
        const cur = selected[a.key];
        if (cur && v.attributes[a.key] !== cur) return false;
      }
      return true;
    });
  };

  return (
    <div className="space-y-3">
      {axes.map((axis) => (
        <div key={axis.key}>
          <div className="text-muted mb-1.5 text-[10px] uppercase tracking-wider">
            {axis.key}
            {selected[axis.key] && (
              <span className="text-foreground/80 ml-2 normal-case">{selected[axis.key]}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {axis.values.map((val) => {
              const active = selected[axis.key] === val;
              const available = isAvailable(axis.key, val);
              const stock = variants
                .filter((variant) => variant.is_active && variant.attributes[axis.key] === val)
                .reduce((sum, variant) => sum + variant.quantity_available, 0);
              return (
                <button
                  key={val}
                  type="button"
                  disabled={!available}
                  onClick={() => onChange({ ...selected, [axis.key]: val })}
                  className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                    active
                      ? 'border-primary bg-primary/10 text-primary'
                      : available
                        ? 'border-border hover:border-foreground/40'
                        : 'border-border/40 text-muted/50 cursor-not-allowed'
                  }`}
                >
                  {val}
                  {!available && <span className="ml-1 text-[10px]">Out of stock</span>}
                  {available && stock > 0 && stock <= 3 && (
                    <span className="ml-1 text-[10px]">Only {stock} left</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Returns the variant matching the current axis selection, or null. */
export function matchVariant(
  variants: ProductVariant[],
  selected: Record<string, string>,
): ProductVariant | null {
  if (!variants.length) return null;
  const axes = Object.keys(selected);
  return (
    variants.find(
      (v) =>
        v.is_active &&
        axes.every((a) => v.attributes[a] === selected[a]) &&
        // require full selection match — every variant axis is chosen
        Object.keys(v.attributes).every((k) => selected[k] !== undefined),
    ) || null
  );
}
