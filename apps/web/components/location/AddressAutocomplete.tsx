'use client';

import { useEffect, useRef, useState } from 'react';
import Input from '@/components/ui/Input';
import { storeApi, type DeliveryReach, type PlaceHit } from '@/lib/api/store';
import type { DevicePoint } from '@/lib/location/device-location';

export function useDeliveryReach(storeLink: string | null | undefined, point: DevicePoint | null) {
  const [reach, setReach] = useState<DeliveryReach | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!storeLink || !point) {
      setReach(null);
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    storeApi
      .deliveryReach(storeLink, point.latitude, point.longitude)
      .then((result) => {
        if (!cancelled) setReach(result);
      })
      .catch(() => {
        if (!cancelled) setReach(null);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [storeLink, point?.latitude, point?.longitude]);

  return { reach, checking };
}

export function DeliveryReachNote({
  reach,
  checking,
}: {
  reach: DeliveryReach | null;
  checking: boolean;
}) {
  if (checking) {
    return <p className="text-muted-foreground text-[11px]">Checking distance...</p>;
  }
  if (!reach) return null;
  return (
    <p
      className={`text-[11px] leading-relaxed ${
        reach.covers ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
      }`}
    >
      {reach.message}
    </p>
  );
}

export default function AddressAutocomplete({
  label,
  value,
  onValueChange,
  onPlace,
  placeholder,
  error,
  disabled,
  appearance = 'checkout',
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  onPlace: (place: PlaceHit) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  appearance?: 'checkout' | 'modal';
}) {
  const [places, setPlaces] = useState<PlaceHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const search = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const query = text.trim();
    if (query.length < 3) {
      setPlaces([]);
      setOpen(false);
      setLoading(false);
      return;
    }
    timer.current = setTimeout(() => {
      const id = ++requestId.current;
      setOpen(true);
      setLoading(true);
      storeApi
        .searchPlaces(query)
        .then((rows) => {
          if (requestId.current !== id) return;
          setPlaces(rows);
          setOpen(true);
        })
        .catch(() => {
          if (requestId.current !== id) return;
          setPlaces([]);
        })
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, 400);
  };

  const pick = (place: PlaceHit) => {
    if (timer.current) clearTimeout(timer.current);
    requestId.current += 1;
    setPlaces([]);
    setOpen(false);
    setLoading(false);
    onPlace(place);
  };

  const list = open ? (
    <ul className="bg-background absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-2xl py-1 shadow-lg">
      {loading && places.length === 0 && (
        <li className="text-muted-foreground px-3 py-2 text-xs">Searching OpenStreetMap...</li>
      )}
      {places.map((place) => (
        <li key={place.id}>
          <button
            type="button"
            onMouseDown={(event) => {
              event.preventDefault();
              pick(place);
            }}
            className="hover:bg-foreground/5 w-full px-3 py-2 text-left text-xs"
          >
            {place.label}
          </button>
        </li>
      ))}
      {!loading && places.length === 0 && (
        <li className="text-muted-foreground px-3 py-2 text-xs">No matching places in Ghana.</li>
      )}
    </ul>
  ) : null;

  return (
    <div className="relative">
      {appearance === 'checkout' ? (
        <Input
          label={label}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          error={error}
          autoComplete="off"
          onChange={(event) => {
            onValueChange(event.target.value);
            search(event.target.value);
          }}
          onFocus={() => {
            if (places.length > 0) setOpen(true);
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 150);
          }}
        />
      ) : (
        <div>
          <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
            {label}
          </label>
          <input
            type="text"
            value={value}
            disabled={disabled}
            autoComplete="off"
            placeholder={placeholder}
            onChange={(event) => {
              onValueChange(event.target.value);
              search(event.target.value);
            }}
            onFocus={() => {
              if (places.length > 0) setOpen(true);
            }}
            onBlur={() => {
              window.setTimeout(() => setOpen(false), 150);
            }}
            className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
          />
        </div>
      )}
      {list}
    </div>
  );
}
