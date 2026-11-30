'use client';

import { Store, Truck, Package } from 'lucide-react';

export type FulfillmentMode = 'PICKUP_ONLY' | 'DELIVERY_ONLY' | 'BOTH';

export function offersPickup(mode?: string | null) {
  return mode !== 'DELIVERY_ONLY';
}

export function offersDelivery(mode?: string | null) {
  return mode !== 'PICKUP_ONLY';
}

const OPTIONS: {
  value: FulfillmentMode;
  title: string;
  description: string;
  icon: typeof Store;
}[] = [
  {
    value: 'PICKUP_ONLY',
    title: 'Pickup only',
    description: 'Buyers collect from your store',
    icon: Store,
  },
  {
    value: 'DELIVERY_ONLY',
    title: 'Delivery only',
    description: 'You send orders to the buyer',
    icon: Truck,
  },
  {
    value: 'BOTH',
    title: 'Pickup and delivery',
    description: 'Buyers choose at checkout',
    icon: Package,
  },
];

export default function FulfillmentSelect({
  value,
  onChange,
}: {
  value: FulfillmentMode;
  onChange: (value: FulfillmentMode) => void;
}) {
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-1 pl-1 text-[11px] font-normal uppercase tracking-wider text-[var(--color-muted)]">
        How buyers receive orders <span className="text-[var(--color-accent)]">*</span>
      </label>
      <div role="radiogroup" aria-label="Pickup or delivery" className="grid gap-3 md:grid-cols-3">
        {OPTIONS.map((option) => {
          const Icon = option.icon;
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={`rounded-2xl border p-4 text-left transition-all ${
                selected
                  ? 'bg-[var(--color-accent)]/5 border-[var(--color-accent)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)]'
              }`}
            >
              <Icon
                className={`mb-2 h-4 w-4 ${selected ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}`}
              />
              <p className="text-sm font-medium text-[var(--color-foreground)]">{option.title}</p>
              <p className="mt-1 text-[11px] leading-snug text-[var(--color-muted)]">
                {option.description}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
