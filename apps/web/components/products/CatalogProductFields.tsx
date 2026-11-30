'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  catalogApi,
  type CatalogAttributeDef,
  type CatalogSchema,
  type SizeStockRow,
} from '@/lib/api/catalog';

interface Props {
  categoryId: string | null;
  attributes: Record<string, string | string[] | boolean>;
  sizes: SizeStockRow[];
  onAttributesChange: (next: Record<string, string | string[] | boolean>) => void;
  onSizesChange: (next: SizeStockRow[]) => void;
  onSchema: (schema: CatalogSchema | null) => void;
}

export default function CatalogProductFields({
  categoryId,
  attributes,
  sizes,
  onAttributesChange,
  onSizesChange,
  onSchema,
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

  const toggleSize = (label: string) => {
    const existing = sizes.find((row) => row.size_label === label);
    onSizesChange(
      existing
        ? sizes.filter((row) => row.size_label !== label)
        : [...sizes, { size_label: label, quantity: '1' }],
    );
  };

  return (
    <div className="space-y-4">
      {schema.attributes.length > 0 && (
        <div className="space-y-3">
          <p className="text-muted text-xs font-semibold uppercase tracking-wider">
            {schema.name} details
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {schema.attributes.map((attr) => (
              <AttributeField
                key={attr.key}
                attr={attr}
                value={attributes[attr.key]}
                onChange={(value) => setAttr(attr.key, value)}
              />
            ))}
          </div>
        </div>
      )}

      {schema.has_dimensions && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(['length', 'width', 'height'] as const).map((key) => (
            <label key={key} className="space-y-1 text-xs">
              <span className="text-muted font-semibold capitalize">{key} (cm)</span>
              <input
                type="number"
                min={0}
                step="0.1"
                value={typeof attributes[key] === 'string' ? attributes[key] : ''}
                onChange={(event) => setAttr(key, event.target.value)}
                className="bg-background text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none"
              />
            </label>
          ))}
        </div>
      )}

      {schema.size_scheme !== 'none' && schema.sizes.length > 0 && (
        <div className="space-y-3">
          <p className="text-muted text-xs font-semibold uppercase tracking-wider">Sizes & stock</p>
          <div className="flex flex-wrap gap-1.5">
            {schema.sizes.map((label) => {
              const selected = sizes.some((row) => row.size_label === label);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleSize(label)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    selected ? 'bg-foreground text-background' : 'bg-background text-muted'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {sizes.length > 0 && (
            <div className="space-y-2">
              {sizes.map((row) => (
                <div key={row.size_label} className="flex items-center gap-2">
                  <span className="w-16 text-sm font-semibold">{row.size_label}</span>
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
                    className="bg-background w-28 rounded-xl px-3 py-2 text-sm outline-none"
                    aria-label={`Quantity for ${row.size_label}`}
                  />
                  <button
                    type="button"
                    onClick={() => toggleSize(row.size_label)}
                    className="text-muted text-xs"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AttributeField({
  attr,
  value,
  onChange,
}: {
  attr: CatalogAttributeDef;
  value: string | string[] | boolean | undefined;
  onChange: (value: string | string[] | boolean) => void;
}) {
  const label = `${attr.name}${attr.unit ? ` (${attr.unit})` : ''}${attr.is_required ? ' *' : ''}`;
  if (attr.type === 'select') {
    return (
      <label className="space-y-1 text-xs">
        <span className="text-muted font-semibold">{label}</span>
        <select
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className="bg-background text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none"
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
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="space-y-1 sm:col-span-2">
        <span className="text-muted text-xs font-semibold">{label}</span>
        <div className="flex flex-wrap gap-1.5">
          {(attr.options ?? []).map((option) => {
            const on = selected.includes(option);
            return (
              <button
                key={option}
                type="button"
                onClick={() =>
                  onChange(on ? selected.filter((item) => item !== option) : [...selected, option])
                }
                className={`rounded-full px-3 py-1 text-xs ${
                  on ? 'bg-foreground text-background' : 'bg-background text-muted'
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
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
        className="bg-background text-foreground w-full rounded-xl px-3 py-2.5 text-sm outline-none"
      />
    </label>
  );
}
