'use client';

import React, { useEffect, useRef, useState } from 'react';
import { swatchBackground } from '@/components/product-detail/ColourSwatches';
import {
  catalogApi,
  type CatalogAttributeDef,
  type CatalogSchema,
  type SizeStockRow,
} from '@/lib/api/catalog';

// Attributes that already live in the top-level product form (avoid double fields)
const DUPLICATE_FORM_ATTRIBUTE_KEYS = new Set(['brand', 'condition']);

export function SizeStockEditor({
  sizes,
  presetSizes = [],
  onSizesChange,
  title = 'Sizes & stock',
  surfaceTone = 'background',
}: {
  sizes: SizeStockRow[];
  presetSizes?: string[];
  onSizesChange: (next: SizeStockRow[]) => void;
  title?: string;
  surfaceTone?: 'background' | 'surface';
}) {
  const [customDraft, setCustomDraft] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);

  const chipOptions = Array.from(new Set([...presetSizes, ...sizes.map((row) => row.size_label)]));

  const toggleSize = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const existing = sizes.find((row) => row.size_label.toLowerCase() === clean.toLowerCase());
    onSizesChange(
      existing
        ? sizes.filter((row) => row.size_label.toLowerCase() !== clean.toLowerCase())
        : [...sizes, { size_label: clean, quantity: '1' }],
    );
  };

  const addCustomSizes = () => {
    const tokens = customDraft
      .split(/[,;\n]+/)
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0 && s.length <= 40);
    if (!tokens.length) {
      setCustomDraft('');
      return;
    }
    const existingKeys = new Set(sizes.map((row) => row.size_label.toLowerCase()));
    const additions: SizeStockRow[] = [];
    for (const token of tokens) {
      const key = token.toLowerCase();
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      additions.push({ size_label: token, quantity: '1' });
    }
    if (additions.length) {
      onSizesChange([...sizes, ...additions]);
    }
    setCustomDraft('');
  };

  const totalStock = sizes.reduce((sum, row) => {
    const n = Number(row.quantity);
    return sum + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  }, 0);

  const inputBg = surfaceTone === 'surface' ? 'bg-surface' : 'bg-background';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted text-xs font-semibold uppercase tracking-wider">{title}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowCustomInput((prev) => !prev)}
            className="text-muted hover:text-foreground text-[11px] font-semibold transition-colors"
          >
            {showCustomInput ? 'Hide custom size' : '+ Add custom size'}
          </button>
          {sizes.length > 0 && (
            <button
              type="button"
              onClick={() => onSizesChange([])}
              className="text-muted hover:text-foreground text-[11px] font-medium transition-colors"
            >
              Clear ({sizes.length})
            </button>
          )}
        </div>
      </div>

      {chipOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chipOptions.map((label) => {
            const selected = sizes.some(
              (row) => row.size_label.toLowerCase() === label.toLowerCase(),
            );
            return (
              <button
                key={label}
                type="button"
                onClick={() => toggleSize(label)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? 'bg-foreground text-background'
                    : `${inputBg} text-muted hover:text-foreground`
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Optional custom size entry — only revealed when seller clicks "+ Add custom size" */}
      {showCustomInput && (
        <div className="flex gap-2">
          <input
            type="text"
            value={customDraft}
            maxLength={120}
            placeholder="e.g. 47, 4XL, 42.5 (comma-separated for multiple)"
            onChange={(event) => setCustomDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addCustomSizes();
              }
            }}
            className={`${inputBg} text-foreground placeholder:text-muted/60 w-full rounded-xl px-3 py-2 text-sm outline-none`}
          />
          <button
            type="button"
            onClick={addCustomSizes}
            className="bg-foreground text-background shrink-0 rounded-xl px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
          >
            Add
          </button>
        </div>
      )}

      {sizes.length > 0 && (
        <div className="space-y-2">
          <div className="text-muted flex items-center justify-between text-[11px]">
            <span>Set available stock for each size</span>
            <span className="text-foreground font-semibold">
              Total: {totalStock} across {sizes.length} {sizes.length === 1 ? 'size' : 'sizes'}
            </span>
          </div>
          {sizes.map((row) => (
            <div key={row.size_label} className="flex items-center gap-2">
              <span className="min-w-16 max-w-32 truncate text-sm font-semibold">
                {row.size_label}
              </span>
              <input
                type="number"
                min={0}
                step={1}
                value={row.quantity}
                onChange={(event) =>
                  onSizesChange(
                    sizes.map((item) =>
                      item.size_label === row.size_label
                        ? { ...item, quantity: event.target.value }
                        : item,
                    ),
                  )
                }
                className={`${inputBg} text-foreground w-28 rounded-xl px-3 py-2 text-sm outline-none`}
                aria-label={`Quantity for ${row.size_label}`}
              />
              <button
                type="button"
                onClick={() => toggleSize(row.size_label)}
                className="text-muted hover:text-foreground text-xs transition-colors"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Props {
  categoryId: string | null;
  attributes: Record<string, string | string[] | boolean>;
  sizes: SizeStockRow[];
  onAttributesChange: (next: Record<string, string | string[] | boolean>) => void;
  onSizesChange: (next: SizeStockRow[]) => void;
  onSchema: (schema: CatalogSchema | null) => void;
  surfaceTone?: 'background' | 'surface';
}

export default function CatalogProductFields({
  categoryId,
  attributes,
  sizes,
  onAttributesChange,
  onSizesChange,
  onSchema,
  surfaceTone = 'background',
}: Props) {
  const [schema, setSchema] = useState<CatalogSchema | null>(null);
  const onSchemaRef = useRef(onSchema);

  useEffect(() => {
    onSchemaRef.current = onSchema;
  }, [onSchema]);

  useEffect(() => {
    if (!categoryId) {
      setSchema(null);
      onSchemaRef.current(null);
      return;
    }
    let cancelled = false;
    catalogApi
      .schema(categoryId)
      .then((next) => {
        if (cancelled) return;
        setSchema(next);
        onSchemaRef.current(next);
      })
      .catch(() => {
        if (cancelled) return;
        setSchema(null);
        onSchemaRef.current(null);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  if (!schema) return null;

  const setAttr = (key: string, value: string | string[] | boolean) => {
    onAttributesChange({ ...attributes, [key]: value });
  };

  const visibleAttributes = schema.attributes.filter(
    (attr) => !DUPLICATE_FORM_ATTRIBUTE_KEYS.has(attr.key.toLowerCase()),
  );

  const inputBg = surfaceTone === 'surface' ? 'bg-surface' : 'bg-background';

  return (
    <div className="space-y-4">
      {schema.size_scheme !== 'none' && schema.sizes.length > 0 && (
        <SizeStockEditor
          sizes={sizes}
          presetSizes={schema.sizes}
          onSizesChange={onSizesChange}
          title="Sizes & stock"
          surfaceTone={surfaceTone}
        />
      )}

      {visibleAttributes.length > 0 && (
        <div className="space-y-3">
          <p className="text-muted text-xs font-semibold uppercase tracking-wider">
            {schema.name} details
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleAttributes.map((attr) => (
              <AttributeField
                key={attr.key}
                attr={attr}
                value={attributes[attr.key]}
                onChange={(value) => setAttr(attr.key, value)}
                inputBg={inputBg}
              />
            ))}
          </div>
        </div>
      )}

      {schema.has_dimensions && (
        <div className="space-y-2">
          <p className="text-muted text-xs font-semibold uppercase tracking-wider">
            Dimensions (cm)
          </p>
          <div className="grid grid-cols-3 gap-3">
            {(['length', 'width', 'height'] as const).map((key) => (
              <label key={key} className="space-y-1 text-xs">
                <span className="text-muted font-semibold capitalize">{key}</span>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={typeof attributes[key] === 'string' ? attributes[key] : ''}
                  onChange={(event) => setAttr(key, event.target.value)}
                  className={`${inputBg} text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none`}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MultiSelectField({
  label,
  options,
  value,
  allowCustom,
  onChange,
  inputBg,
}: {
  label: string;
  options: string[];
  value: string[];
  allowCustom: boolean;
  onChange: (value: string | string[] | boolean) => void;
  inputBg: string;
}) {
  const [draft, setDraft] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const choices = Array.from(new Set([...options, ...value]));

  const addCustom = () => {
    const tokens = draft
      .split(/[,;\n]+/)
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0 && s.length <= 40);
    if (!tokens.length) {
      setDraft('');
      return;
    }
    const existing = new Set(value.map((item) => item.toLowerCase()));
    const next = [...value];
    for (const token of tokens) {
      if (!existing.has(token.toLowerCase())) {
        existing.add(token.toLowerCase());
        next.push(token);
      }
    }
    onChange(next);
    setDraft('');
  };

  return (
    <div className="space-y-2 sm:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted text-xs font-semibold">{label}</span>
        {allowCustom && (
          <button
            type="button"
            onClick={() => setShowCustomInput((prev) => !prev)}
            className="text-muted hover:text-foreground text-[11px] font-semibold transition-colors"
          >
            {showCustomInput ? 'Hide custom colour' : '+ Add custom colour'}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((option) => {
          const on = value.some((item) => item.toLowerCase() === option.toLowerCase());
          const background = allowCustom ? swatchBackground(option) : null;
          return (
            <button
              key={option}
              type="button"
              onClick={() =>
                onChange(
                  on
                    ? value.filter((item) => item.toLowerCase() !== option.toLowerCase())
                    : [...value, option],
                )
              }
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                on ? 'bg-foreground text-background' : `${inputBg} text-muted hover:text-foreground`
              }`}
            >
              {allowCustom && (
                <span
                  className="h-3.5 w-3.5 rounded-full border border-black/10"
                  style={{ background: background || '#e5e5e5' }}
                />
              )}
              {option}
            </button>
          );
        })}
      </div>
      {allowCustom && showCustomInput && (
        <div className="flex gap-2">
          <input
            value={draft}
            maxLength={80}
            placeholder="e.g. Burgundy, Rose Gold (comma-separated)"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addCustom();
              }
            }}
            className={`${inputBg} text-foreground w-full rounded-xl px-3 py-2 text-sm outline-none`}
          />
          <button
            type="button"
            onClick={addCustom}
            className="bg-foreground text-background shrink-0 rounded-xl px-3 text-xs font-semibold"
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
}

function AttributeField({
  attr,
  value,
  onChange,
  inputBg,
}: {
  attr: CatalogAttributeDef;
  value: string | string[] | boolean | undefined;
  onChange: (value: string | string[] | boolean) => void;
  inputBg: string;
}) {
  const label = `${attr.name}${attr.unit ? ` (${attr.unit})` : ''}${attr.is_required ? ' *' : ''}`;
  if (attr.type === 'select') {
    return (
      <label className="space-y-1 text-xs">
        <span className="text-muted font-semibold">{label}</span>
        <select
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputBg} text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none`}
        >
          <option value="">Select</option>
          {(attr.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (attr.type === 'multi_select') {
    return (
      <MultiSelectField
        label={label}
        options={attr.options ?? []}
        value={Array.isArray(value) ? value : []}
        allowCustom={attr.key === 'colour' || attr.key === 'color'}
        onChange={onChange}
        inputBg={inputBg}
      />
    );
  }
  if (attr.type === 'boolean') {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
        {label}
      </label>
    );
  }
  return (
    <label className="space-y-1 text-xs">
      <span className="text-muted font-semibold">{label}</span>
      <input
        type={attr.type === 'number' ? 'number' : 'text'}
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputBg} text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none`}
      />
    </label>
  );
}
