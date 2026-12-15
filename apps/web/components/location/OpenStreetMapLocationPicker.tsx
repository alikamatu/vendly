'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  CheckCircle2,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { storeApi, type PlaceHit } from '@/lib/api/store';
import { readDeviceLocation } from '@/lib/location/device-location';
import type { MapPinPoint } from './LeafletMapCanvas';

const LeafletMapCanvas = dynamic(() => import('./LeafletMapCanvas'), {
  ssr: false,
  loading: () => (
    <div className="bg-[var(--color-foreground)]/[0.04] flex h-60 w-full items-center justify-center gap-2 text-xs text-[var(--color-muted)] sm:h-64">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span>Loading map...</span>
    </div>
  ),
});

export interface SyncedLocationValue {
  latitude: number | null;
  longitude: number | null;
  location_id: string;
  region: string;
  city: string;
  address: string;
  /** Optional landmark or directions note entered by the user. */
  area: string;
}

export const EMPTY_SYNCED_LOCATION: SyncedLocationValue = {
  latitude: null,
  longitude: null,
  location_id: '',
  region: '',
  city: '',
  address: '',
  area: '',
};

interface OpenStreetMapLocationPickerProps {
  value: SyncedLocationValue;
  onChange: (next: SyncedLocationValue) => void;
  disabled?: boolean;
  label?: string;
  helperText?: string;
  searchPlaceholder?: string;
  mapHeightClassName?: string;
  /** Show interactive Leaflet map preview. Defaults to false for fast mobile load. */
  showMap?: boolean;
  showLandmarkOption?: boolean;
  compact?: boolean;
  error?: string;
}

export default function OpenStreetMapLocationPicker({
  value,
  onChange,
  disabled = false,
  label = 'Store Location',
  helperText,
  searchPlaceholder = 'Search street, estate, area, or city in Ghana (e.g. East Legon, Spintex, Adum)',
  mapHeightClassName,
  showMap = false,
  showLandmarkOption = true,
  compact = false,
  error,
}: OpenStreetMapLocationPickerProps) {
  const resolvedHelperText =
    helperText ??
    (showMap
      ? 'Search places, use your GPS, or tap/drag the pin directly on the map. Your city, region, and coordinates stay automatically synced.'
      : 'Search places in Ghana or use your current location. Your address, city, region, and coordinates stay automatically synced.');
  const resolvedMapHeight = mapHeightClassName ?? (compact ? 'h-44 sm:h-48' : 'h-60 sm:h-64');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceHit[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [resolvingPin, setResolvingPin] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [showLandmarkInput, setShowLandmarkInput] = useState(Boolean(value.area));

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchSeqRef = useRef(0);
  const reverseSeqRef = useRef(0);
  const latestValueRef = useRef(value);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  // If saved landmark note arrives asynchronously on page hydration, show the field
  useEffect(() => {
    if (value.area && !showLandmarkInput) {
      setShowLandmarkInput(true);
    }
  }, [value.area, showLandmarkInput]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Debounced OpenStreetMap place search (Ghana-bounded via API)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = setTimeout(() => {
      setSearching(true);
      storeApi
        .searchPlaces(q)
        .then((hits) => {
          if (searchSeqRef.current !== seq) return;
          setResults(hits);
          setDropdownOpen(true);
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setResults([]);
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 280);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const pinPoint = useMemo<MapPinPoint | null>(() => {
    if (value.latitude == null || value.longitude == null) return null;
    if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) {
      return null;
    }
    return { latitude: value.latitude, longitude: value.longitude };
  }, [value.latitude, value.longitude]);

  const hasSyncedLocation = Boolean(
    pinPoint || value.location_id || value.address || (value.city && value.region),
  );

  const reverseAndSync = async (
    latitude: number,
    longitude: number,
    options?: {
      notifySuccess?: boolean;
      fallbackAddress?: string;
      fallbackCity?: string;
      fallbackRegion?: string;
      fallbackLocationId?: string;
    },
  ) => {
    const seq = ++reverseSeqRef.current;
    setResolvingPin(true);

    // Immediately sync the map coordinates so the pin feels instant
    const current = latestValueRef.current;
    onChange({
      ...current,
      latitude,
      longitude,
      address: options?.fallbackAddress ?? current.address,
      city: options?.fallbackCity ?? current.city,
      region: options?.fallbackRegion ?? current.region,
      location_id: options?.fallbackLocationId ?? current.location_id,
    });

    try {
      const resolved = await storeApi.reversePlace(latitude, longitude);
      if (reverseSeqRef.current !== seq) return;

      const latest = latestValueRef.current;
      const nextCity = resolved.city || options?.fallbackCity || '';
      const nextRegion = resolved.region || options?.fallbackRegion || '';
      const nextAddress =
        resolved.address ||
        options?.fallbackAddress ||
        [resolved.area, nextCity, nextRegion].filter(Boolean).join(', ') ||
        `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

      onChange({
        ...latest,
        latitude,
        longitude,
        location_id: resolved.location_id || options?.fallbackLocationId || '',
        region: nextRegion,
        city: nextCity,
        address: nextAddress,
      });

      if (options?.notifySuccess) {
        toast.success(
          nextCity
            ? `Location pinned: ${nextCity}${nextRegion ? `, ${nextRegion}` : ''}`
            : 'Location pinned on map.',
        );
      }
    } catch {
      if (reverseSeqRef.current !== seq) return;
      if (options?.notifySuccess) {
        toast.error(
          'Pinned on map, but could not look up the street name. Try tapping a nearby spot or searching.',
        );
      }
    } finally {
      if (reverseSeqRef.current === seq) {
        setResolvingPin(false);
      }
    }
  };

  const handleSelectHit = (hit: PlaceHit) => {
    setDropdownOpen(false);
    setSearchQuery('');
    setResults([]);

    const current = latestValueRef.current;
    const hitAddress = hit.address || hit.label;
    const hasCompleteStructured = Boolean(hit.location_id && hit.city && hit.region);

    onChange({
      ...current,
      latitude: hit.latitude,
      longitude: hit.longitude,
      location_id: hit.location_id || '',
      region: hit.region || '',
      city: hit.city || '',
      address: hitAddress,
    });

    // If OSM hit is missing a matched DB location_id/city/region, enrich cleanly via reverse lookup
    if (!hasCompleteStructured) {
      void reverseAndSync(hit.latitude, hit.longitude, {
        fallbackAddress: hitAddress,
        fallbackCity: hit.city || '',
        fallbackRegion: hit.region || '',
        fallbackLocationId: hit.location_id || '',
      });
    }
  };

  const handleUseCurrentLocation = async () => {
    if (disabled || locatingGps) return;
    setLocatingGps(true);
    try {
      const point = await readDeviceLocation();
      await reverseAndSync(point.latitude, point.longitude, {
        notifySuccess: true,
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not access your current location.');
    } finally {
      setLocatingGps(false);
    }
  };

  const handleMapPinChange = (point: MapPinPoint) => {
    void reverseAndSync(point.latitude, point.longitude);
  };

  const handleClearLocation = () => {
    reverseSeqRef.current += 1;
    setResolvingPin(false);
    setSearchQuery('');
    setResults([]);
    setDropdownOpen(false);
    onChange({
      ...EMPTY_SYNCED_LOCATION,
      area: value.area,
    });
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {(label || resolvedHelperText) && (
        <div>
          {label && (
            <label
              className={
                compact
                  ? 'text-muted block text-[10px] font-medium uppercase tracking-wider'
                  : 'text-foreground block text-sm font-medium'
              }
            >
              {label}
            </label>
          )}
          {resolvedHelperText && (
            <p
              className={`mt-0.5 leading-relaxed text-[var(--color-muted)] ${
                compact ? 'text-[11px]' : 'text-xs'
              }`}
            >
              {resolvedHelperText}
            </p>
          )}
        </div>
      )}

      {/* Unified Search Bar + GPS Button */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div ref={searchContainerRef} className="relative flex-1">
          <Search
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-[var(--color-muted)] ${
              compact ? 'left-3 h-3.5 w-3.5' : 'left-3.5 h-4 w-4'
            }`}
          />
          <input
            type="text"
            value={searchQuery}
            disabled={disabled}
            onFocus={() => {
              if (results.length > 0) setDropdownOpen(true);
            }}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setDropdownOpen(false);
            }}
            placeholder={searchPlaceholder}
            className={`text-foreground w-full rounded-xl border border-[var(--color-border)] transition-colors placeholder:text-[var(--color-muted)] focus:border-[var(--color-foreground)] focus:outline-none disabled:opacity-60 ${
              compact
                ? 'bg-[var(--color-background)] py-2 pl-9 pr-8 text-xs'
                : 'bg-[var(--color-foreground)]/[0.03] py-2.5 pl-10 pr-9 text-sm'
            }`}
          />
          {searching ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--color-muted)]" />
          ) : searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setResults([]);
                setDropdownOpen(false);
              }}
              aria-label="Clear search"
              className="hover:text-foreground absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {/* Search Suggestions Dropdown */}
          {dropdownOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-hidden overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] shadow-lg">
              {searching && results.length === 0 ? (
                <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-[var(--color-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Searching Ghana places...
                </div>
              ) : results.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-[var(--color-muted)]">
                  No places found for &ldquo;{searchQuery.trim()}&rdquo;. Try a nearby neighborhood
                  or click{' '}
                  <strong className="text-foreground font-medium">Use current location</strong>.
                </div>
              ) : (
                <ul className="divide-[var(--color-border)]/60 divide-y">
                  {results.map((hit) => {
                    const subtitle = [hit.city, hit.region].filter(Boolean).join(', ');
                    return (
                      <li key={hit.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectHit(hit)}
                          className="hover:bg-[var(--color-foreground)]/[0.04] flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors"
                        >
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                          <div className="min-w-0 flex-1">
                            <p className="text-foreground truncate text-sm font-medium">
                              {hit.label}
                            </p>
                            {subtitle && (
                              <p className="truncate text-[11px] text-[var(--color-muted)]">
                                {subtitle}
                              </p>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={disabled || locatingGps}
          onClick={() => void handleUseCurrentLocation()}
          className={`bg-[var(--color-foreground)]/[0.04] hover:bg-[var(--color-foreground)]/[0.08] text-foreground inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--color-border)] font-semibold transition-colors disabled:opacity-50 ${
            compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'
          }`}
        >
          {locatingGps ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5" />
          )}
          <span>
            {locatingGps ? 'Locating...' : compact ? 'My location' : 'Use current location'}
          </span>
        </button>
      </div>

      {/* Integrated Interactive Map (rendered only when showMap is explicitly enabled) */}
      {showMap && (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--color-border)]">
          <LeafletMapCanvas
            point={pinPoint}
            onPinChange={handleMapPinChange}
            disabled={disabled}
            heightClassName={resolvedMapHeight}
          />

          {/* Subtle instructional / resolving overlay */}
          <div className="pointer-events-none absolute left-12 right-2.5 top-2.5 z-[400] flex justify-end">
            <div className="bg-[var(--color-background)]/92 text-foreground inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur-sm">
              {resolvingPin ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-emerald-600" />
                  <span>Syncing address from map...</span>
                </>
              ) : (
                <>
                  <Navigation className="h-3 w-3 text-emerald-600" />
                  <span>
                    {pinPoint
                      ? 'Tap map or drag pin to adjust'
                      : 'Tap anywhere on the map to drop your pin'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Read-only Map-Synced Location Summary Card */}
      {hasSyncedLocation ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3.5 py-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div className="min-w-0 space-y-1">
              <p className="text-foreground break-words text-xs font-semibold">
                {value.address ||
                  [value.city, value.region].filter(Boolean).join(', ') ||
                  'Pinned on map'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-muted)]">
                {(value.city || value.region) && (
                  <span className="bg-[var(--color-background)]/80 text-foreground inline-flex items-center rounded-full border border-[var(--color-border)] px-2 py-0.5 font-medium">
                    {[value.city, value.region].filter(Boolean).join(' • ')}
                  </span>
                )}
                {pinPoint && (
                  <span className="font-mono text-[10px] opacity-80">
                    {pinPoint.latitude.toFixed(5)}, {pinPoint.longitude.toFixed(5)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {!disabled && (
            <button
              type="button"
              onClick={handleClearLocation}
              className="hover:text-foreground hover:bg-[var(--color-foreground)]/[0.05] shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--color-muted)] transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--color-border)] px-3.5 py-2.5 text-xs text-[var(--color-muted)]">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span>
            {resolvingPin ? (
              'Syncing your location...'
            ) : (
              <>
                No location selected yet. Search above or click{' '}
                <strong className="text-foreground font-medium">
                  {compact ? 'My location' : 'Use current location'}
                </strong>
                .
              </>
            )}
          </span>
        </div>
      )}

      {error && <p className="text-[11px] font-medium text-red-500">{error}</p>}

      {/* Optional Landmark / Directions Note (User Chooses to Display & Use) */}
      {showLandmarkOption && (
        <div>
          {!showLandmarkInput ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setShowLandmarkInput(true)}
              className="hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-muted)] transition-colors disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add landmark or directions (optional)</span>
            </button>
          ) : (
            <div className="bg-[var(--color-foreground)]/[0.02] space-y-2 rounded-xl border border-[var(--color-border)] p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-foreground text-xs font-medium">
                  Landmark or directions{' '}
                  <span className="font-normal text-[var(--color-muted)]">(optional)</span>
                </label>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange({ ...value, area: '' });
                    setShowLandmarkInput(false);
                  }}
                  className="hover:text-foreground text-[11px] text-[var(--color-muted)] transition-colors"
                >
                  Remove
                </button>
              </div>
              <input
                type="text"
                value={value.area}
                disabled={disabled}
                maxLength={160}
                onChange={(e) => onChange({ ...value, area: e.target.value })}
                placeholder="e.g. Blue kiosk opposite Shell station, East Legon"
                className="text-foreground w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm transition-colors placeholder:text-[var(--color-muted)] focus:border-[var(--color-foreground)] focus:outline-none disabled:opacity-60"
              />
              <p className="text-[11px] text-[var(--color-muted)]">
                Helpful for buyers and riders finding your exact entrance. Does not change your map
                pin.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
