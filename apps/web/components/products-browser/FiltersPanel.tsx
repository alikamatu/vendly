'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, RefreshCcw } from 'lucide-react';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import type { ProductsBrowserState } from '@/hooks/useProductsBrowser';
import { SERVICE_AREA_LABEL, DELIVERY_TIME_LABEL } from '@/hooks/useProductsBrowser';
import type { HomeCategory } from '@/hooks/useHomeData';
import type { ServiceAreaFilter, DeliveryTimeFilter } from '@/lib/api/product';
import { onboardingApi, type LocationCity } from '@/lib/api/onboarding';
import { catalogApi, type CatalogSchema } from '@/lib/api/catalog';

interface FiltersPanelProps {
  state: ProductsBrowserState;
  categories: HomeCategory[];
  brands: string[];
  conditions?: string[];
  /** Compact = used in mobile drawer */
  compact?: boolean;
}

const CONDITION_OPTIONS = ['new', 'refurbished', 'used_like_new', 'used_good', 'used_fair'];

export default function FiltersPanel({
  state,
  categories,
  brands,
  conditions = CONDITION_OPTIONS,
  compact = false,
}: FiltersPanelProps) {
  return (
    <div className={`space-y-${compact ? '4' : '5'}`}>
      <Group title="Quick filters">
        <ToggleRow label="In stock only" checked={state.inStock} onChange={state.setInStock} />
        <ToggleRow label="On sale" checked={state.hasDiscount} onChange={state.setHasDiscount} />
        <ToggleRow label="With video" checked={state.hasVideo} onChange={state.setHasVideo} />
      </Group>

      <Group title="Category">
        <Select
          value={state.category ?? ''}
          onChange={(val) => state.setCategory(val || null)}
          options={[
            { value: '', label: 'All categories' },
            ...categories.map((c) => ({ value: c.name, label: c.name })),
          ]}
          size="sm"
        />
      </Group>

      <SizeFilter
        category={state.category}
        subcategory={state.subcategory}
        size={state.size}
        facet={state.facet}
        onSize={state.setSize}
        onFacet={state.setFacet}
      />

      {brands.length > 0 && (
        <Group title="Brand">
          <Select
            value={state.brand ?? ''}
            onChange={(val) => state.setBrand(val || null)}
            options={[
              { value: '', label: 'All brands' },
              ...brands.map((b) => ({ value: b, label: b })),
            ]}
            size="sm"
          />
        </Group>
      )}

      <Group title="Price (GH₵)">
        <PriceRange min={state.minPrice} max={state.maxPrice} onChange={state.setPrice} />
      </Group>

      <Group title="Condition">
        <div className="grid grid-cols-2 gap-1.5">
          {conditions.map((c) => {
            const active = state.condition === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => state.setCondition(active ? null : c)}
                className={`h-9 rounded-xl px-3 text-left text-[11px] font-medium capitalize transition-colors ${
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-surface text-foreground hover:bg-foreground/[0.08]'
                }`}
              >
                {c.replace(/_/g, ' ')}
              </button>
            );
          })}
        </div>
      </Group>

      <Group title="Location">
        <LocationFilter state={state} />
      </Group>

      <Group title="Delivery">
        <DeliveryFilter state={state} />
      </Group>

      <button
        type="button"
        onClick={state.clearAll}
        className="inline-flex items-center gap-1.5 text-[11px] font-normal text-[var(--color-muted)] transition-colors hover:text-[var(--color-foreground)]"
      >
        <RefreshCcw className="h-3 w-3" />
        Reset filters
      </button>
    </div>
  );
}

function LocationFilter({ state }: { state: ProductsBrowserState }) {
  const [regions, setRegions] = useState<string[]>([]);
  const [cities, setCities] = useState<LocationCity[]>([]);
  const [loadingRegions, setLoadingRegions] = useState(true);
  const [loadingCities, setLoadingCities] = useState(false);

  useEffect(() => {
    let cancelled = false;
    onboardingApi
      .getRegions()
      .then((rs) => !cancelled && setRegions(rs))
      .catch(() => {})
      .finally(() => !cancelled && setLoadingRegions(false));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!state.region) {
      setCities([]);
      return;
    }
    let cancelled = false;
    setLoadingCities(true);
    onboardingApi
      .getCitiesByRegion(state.region)
      .then((cs) => !cancelled && setCities(cs))
      .catch(() => {})
      .finally(() => !cancelled && setLoadingCities(false));
    return () => {
      cancelled = true;
    };
  }, [state.region]);

  return (
    <div className="space-y-2">
      <Select
        value={state.region ?? ''}
        onChange={(val) => state.setRegion(val || null)}
        options={[
          { value: '', label: 'Any region' },
          ...regions.map((r) => ({ value: r, label: r })),
        ]}
        disabled={loadingRegions}
        placeholder="Any region"
        size="sm"
      />
      <Select
        value={state.cityId ?? ''}
        onChange={(val) => state.setCityId(val || null)}
        options={[
          { value: '', label: state.region ? 'Any city' : 'Pick a region first' },
          ...cities.map((c) => ({ value: c.id, label: c.city })),
        ]}
        disabled={!state.region || loadingCities}
        placeholder={state.region ? 'Any city' : 'Pick a region first'}
        size="sm"
      />
    </div>
  );
}

function DeliveryFilter({ state }: { state: ProductsBrowserState }) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="px-0.5 text-[10px] font-normal uppercase tracking-wider text-[var(--color-muted)]">
          Service area
        </p>
        <div className="grid grid-cols-1 gap-1.5">
          {(['SAME_CITY', 'NEARBY_STATES', 'NATIONWIDE'] as ServiceAreaFilter[]).map((sa) => {
            const active = state.serviceArea === sa;
            return (
              <button
                key={sa}
                type="button"
                onClick={() => state.setServiceArea(active ? null : sa)}
                className={`h-9 rounded-xl px-3 text-left text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-surface text-foreground hover:bg-foreground/[0.08]'
                }`}
              >
                {SERVICE_AREA_LABEL[sa]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="px-0.5 text-[10px] font-normal uppercase tracking-wider text-[var(--color-muted)]">
          Average delivery
        </p>
        <Select
          value={state.deliveryTime ?? ''}
          onChange={(val) => state.setDeliveryTime((val || null) as DeliveryTimeFilter | null)}
          options={[
            { value: '', label: 'Any delivery time' },
            ...(
              [
                'SAME_DAY',
                'NEXT_DAY',
                'TWO_TO_THREE_DAYS',
                'FOUR_TO_SEVEN_DAYS',
                'MORE_THAN_ONE_WEEK',
              ] as DeliveryTimeFilter[]
            ).map((d) => ({
              value: d,
              label: DELIVERY_TIME_LABEL[d],
            })),
          ]}
          size="sm"
        />
      </div>
    </div>
  );
}

const fieldClass =
  'w-full h-10 px-3 rounded-xl bg-surface text-xs text-foreground placeholder:text-muted/60 outline-none transition-colors';

function SizeFilter({
  category,
  subcategory,
  size,
  facet,
  onSize,
  onFacet,
}: {
  category: string | null;
  subcategory: string | null;
  size: string | null;
  facet: string | null;
  onSize: (value: string | null) => void;
  onFacet: (value: string | null) => void;
}) {
  const [schema, setSchema] = useState<CatalogSchema | null>(null);
  const [children, setChildren] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!category) {
      setChildren([]);
      setSchema(null);
      return;
    }
    let cancelled = false;
    catalogApi
      .tree()
      .then((tree) => {
        if (cancelled) return;
        const parent = tree.find((item) => item.name.toLowerCase() === category.toLowerCase());
        setChildren(parent?.children ?? []);
      })
      .catch(() => {
        if (!cancelled) setChildren([]);
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  useEffect(() => {
    const match = children.find((child) => child.name === subcategory);
    if (!match) {
      setSchema(null);
      return;
    }
    let cancelled = false;
    catalogApi
      .schema(match.id)
      .then((next) => {
        if (!cancelled) setSchema(next);
      })
      .catch(() => {
        if (!cancelled) setSchema(null);
      });
    return () => {
      cancelled = true;
    };
  }, [children, subcategory]);

  if (!schema) return null;
  const filterable =
    schema.attributes.filter(
      (attr) => attr.is_filterable && (attr.type === 'select' || attr.type === 'boolean'),
    ) ?? [];
  if (schema.sizes.length === 0 && filterable.length === 0) return null;

  return (
    <Group title="Category details">
      {schema && schema.sizes.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {schema.sizes.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => onSize(size === label ? null : label)}
              className={`rounded-full px-2.5 py-1 text-[11px] ${
                size === label ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {filterable.map((attr) => (
        <div key={attr.key} className="mt-3">
          <p className="text-muted mb-1.5 text-[10px] font-semibold uppercase tracking-wider">
            {attr.name}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(attr.type === 'boolean' ? ['Yes', 'No'] : (attr.options ?? [])).map((option) => {
              const value = attr.type === 'boolean' ? String(option === 'Yes') : option;
              const token = `${attr.key}:${value}`;
              const active = facet === token;
              return (
                <button
                  key={token}
                  type="button"
                  onClick={() => onFacet(active ? null : token)}
                  className={`rounded-full px-2.5 py-1 text-[11px] ${
                    active ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Group>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details open className="group/details">
      <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-2 pb-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--color-muted)]">
          {title}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-[var(--color-muted)] transition-transform group-open/details:rotate-180" />
      </summary>
      <div className="space-y-2 pt-1">{children}</div>
    </details>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5">
      <span className="text-[12px] text-[var(--color-foreground)]">{label}</span>
      <span
        className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${
          checked ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border)]'
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-[var(--color-background)] transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </span>
    </label>
  );
}

function PriceRange({
  min,
  max,
  onChange,
}: {
  min: number | null;
  max: number | null;
  onChange: (min: number | null, max: number | null) => void;
}) {
  const [draftMin, setDraftMin] = useState<string>(min != null ? String(min) : '');
  const [draftMax, setDraftMax] = useState<string>(max != null ? String(max) : '');

  // Reflect external clears
  useEffect(() => {
    setDraftMin(min != null ? String(min) : '');
  }, [min]);
  useEffect(() => {
    setDraftMax(max != null ? String(max) : '');
  }, [max]);

  function commit() {
    const a = draftMin === '' ? null : Number(draftMin);
    const b = draftMax === '' ? null : Number(draftMax);
    onChange(
      Number.isFinite(a as number) ? (a as number) : null,
      Number.isFinite(b as number) ? (b as number) : null,
    );
  }

  return (
    <div className="flex items-center gap-2">
      <input
        type="number"
        inputMode="numeric"
        placeholder="Min"
        value={draftMin}
        onChange={(e) => setDraftMin(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={fieldClass}
      />
      <span className="text-xs text-[var(--color-muted)]">—</span>
      <input
        type="number"
        inputMode="numeric"
        placeholder="Max"
        value={draftMax}
        onChange={(e) => setDraftMax(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={fieldClass}
      />
    </div>
  );
}
