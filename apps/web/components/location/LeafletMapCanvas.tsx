'use client';

import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type * as LeafletNS from 'leaflet';

export interface MapPinPoint {
  latitude: number;
  longitude: number;
}

type MapLayerStyle = 'streets' | 'satellite';

interface LeafletMapCanvasProps {
  point: MapPinPoint | null;
  onPinChange: (point: MapPinPoint) => void;
  disabled?: boolean;
  heightClassName?: string;
}

// Default map center: Accra, Ghana
const GHANA_DEFAULT_CENTER: [number, number] = [5.6037, -0.187];
const GHANA_DEFAULT_ZOOM = 12;
const PIN_ZOOM = 16;

const MAPTILER_KEY = (process.env.NEXT_PUBLIC_MAPTILER_KEY || '').trim();
const CUSTOM_OPENMAPTILES_URL = (process.env.NEXT_PUBLIC_OPENMAPTILES_URL || '').trim();

function buildTileLayers(L: typeof LeafletNS, style: MapLayerStyle): LeafletNS.LayerGroup {
  if (style === 'satellite') {
    // Official OpenMapTiles / MapTiler Hybrid Satellite (imagery + street & POI labels)
    if (MAPTILER_KEY) {
      return L.layerGroup([
        L.tileLayer(
          `https://api.maptiler.com/maps/hybrid/256/{z}/{x}/{y}@2x.png?key=${encodeURIComponent(MAPTILER_KEY)}`,
          {
            attribution: '&copy; MapTiler &copy; OpenMapTiles &copy; OpenStreetMap contributors',
            maxZoom: 19,
            tileSize: 256,
          },
        ),
      ]);
    }
    // Zero-key Satellite + OpenMapTiles-style labels overlay
    return L.layerGroup([
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
          maxZoom: 19,
        },
      ),
      L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
        {
          attribution: '&copy; CARTO &copy; OpenStreetMap contributors',
          subdomains: 'abcd',
          maxZoom: 19,
        },
      ),
    ]);
  }

  // Street map layer priority:
  // 1) Self-hosted OpenMapTiles (e.g. TileServer GL)
  if (CUSTOM_OPENMAPTILES_URL) {
    return L.layerGroup([
      L.tileLayer(CUSTOM_OPENMAPTILES_URL, {
        attribution: '&copy; OpenMapTiles &copy; OpenStreetMap contributors',
        maxZoom: 19,
      }),
    ]);
  }

  // 2) Official MapTiler OpenMapTiles Streets v2 (richer POIs, buildings, neighborhoods)
  if (MAPTILER_KEY) {
    return L.layerGroup([
      L.tileLayer(
        `https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}@2x.png?key=${encodeURIComponent(MAPTILER_KEY)}`,
        {
          attribution: '&copy; MapTiler &copy; OpenMapTiles &copy; OpenStreetMap contributors',
          maxZoom: 19,
          tileSize: 256,
        },
      ),
    ]);
  }

  // 3) Free zero-key CARTO Voyager (OpenMapTiles-derived clean labels & POIs)
  return L.layerGroup([
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; CARTO &copy; OpenMapTiles &copy; OpenStreetMap contributors',
      subdomains: 'abcd',
      maxZoom: 19,
    }),
  ]);
}

function createPinIcon(L: typeof LeafletNS) {
  return L.divIcon({
    className: 'verndly-osm-pin-wrapper',
    html: `
      <div style="position:relative;width:36px;height:44px;display:flex;align-items:center;justify-content:center;cursor:grab;">
        <span style="position:absolute;bottom:2px;width:14px;height:6px;border-radius:9999px;background:rgba(15,23,42,0.28);filter:blur(1px);"></span>
        <svg width="34" height="42" viewBox="0 0 34 42" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 4px 8px rgba(0,0,0,0.25));">
          <path d="M17 1C8.716 1 2 7.716 2 16C2 26.8 15.1 39.2 16.25 40.25C16.68 40.65 17.32 40.65 17.75 40.25C18.9 39.2 32 26.8 32 16C32 7.716 25.284 1 17 1Z" fill="#0F172A" stroke="#FFFFFF" stroke-width="2"/>
          <circle cx="17" cy="16" r="5.5" fill="#FFFFFF"/>
          <circle cx="17" cy="16" r="2.5" fill="#10B981"/>
        </svg>
      </div>
    `,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
  });
}

export default function LeafletMapCanvas({
  point,
  onPinChange,
  disabled = false,
  heightClassName = 'h-60 sm:h-64',
}: LeafletMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const markerRef = useRef<LeafletNS.Marker | null>(null);
  const tileGroupRef = useRef<LeafletNS.LayerGroup | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  const disabledRef = useRef(disabled);
  const initialPointRef = useRef(point);
  const [layerStyle, setLayerStyle] = useState<MapLayerStyle>('streets');

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  useEffect(() => {
    disabledRef.current = disabled;
    const marker = markerRef.current;
    if (marker?.dragging) {
      if (disabled) marker.dragging.disable();
      else marker.dragging.enable();
    }
  }, [disabled]);

  // Mount Leaflet map once on the client
  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    const mount = async () => {
      const container = containerRef.current;
      if (!container || mapRef.current) return;

      const L = await import('leaflet');
      if (cancelled || !containerRef.current) return;
      leafletRef.current = L;

      const initial = initialPointRef.current;
      const startCenter: [number, number] = initial
        ? [initial.latitude, initial.longitude]
        : GHANA_DEFAULT_CENTER;
      const startZoom = initial ? PIN_ZOOM : GHANA_DEFAULT_ZOOM;

      const map = L.map(container, {
        center: startCenter,
        zoom: startZoom,
        minZoom: 6,
        maxZoom: 19,
        maxBounds: [
          [4.2, -3.8],
          [11.6, 1.8],
        ],
        maxBoundsViscosity: 0.75,
        zoomControl: true,
        scrollWheelZoom: false,
      });

      const initialTiles = buildTileLayers(L, 'streets');
      initialTiles.addTo(map);
      tileGroupRef.current = initialTiles;

      const placeOrMoveMarker = (lat: number, lng: number) => {
        if (markerRef.current) {
          markerRef.current.setLatLng([lat, lng]);
          return;
        }
        const marker = L.marker([lat, lng], {
          draggable: !disabledRef.current,
          icon: createPinIcon(L),
        }).addTo(map);

        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          onPinChangeRef.current({
            latitude: Number(pos.lat.toFixed(6)),
            longitude: Number(pos.lng.toFixed(6)),
          });
        });

        markerRef.current = marker;
      };

      if (initial) {
        placeOrMoveMarker(initial.latitude, initial.longitude);
      }

      map.on('click', (e: LeafletNS.LeafletMouseEvent) => {
        if (disabledRef.current) return;
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        placeOrMoveMarker(lat, lng);
        onPinChangeRef.current({ latitude: lat, longitude: lng });
      });

      mapRef.current = map;

      // Keep tile layout crisp inside stepped/animated containers
      requestAnimationFrame(() => {
        if (!cancelled && mapRef.current) {
          mapRef.current.invalidateSize();
        }
      });

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          mapRef.current?.invalidateSize();
        });
        resizeObserver.observe(container);
      }
    };

    void mount();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      tileGroupRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Swap between OpenMapTiles Streets and Satellite Hybrid layers
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;

    if (tileGroupRef.current) {
      map.removeLayer(tileGroupRef.current);
    }
    const nextTiles = buildTileLayers(L, layerStyle);
    nextTiles.addTo(map);
    tileGroupRef.current = nextTiles;
  }, [layerStyle]);

  // Sync external pin changes (from Search, GPS, or hydrated saved data)
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;

    if (!point) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      return;
    }

    const { latitude, longitude } = point;
    if (markerRef.current) {
      const current = markerRef.current.getLatLng();
      const movedEnough =
        Math.abs(current.lat - latitude) > 0.00001 || Math.abs(current.lng - longitude) > 0.00001;
      if (movedEnough) {
        markerRef.current.setLatLng([latitude, longitude]);
      }
    } else {
      const marker = L.marker([latitude, longitude], {
        draggable: !disabledRef.current,
        icon: createPinIcon(L),
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPinChangeRef.current({
          latitude: Number(pos.lat.toFixed(6)),
          longitude: Number(pos.lng.toFixed(6)),
        });
      });

      markerRef.current = marker;
    }

    const targetZoom = Math.max(map.getZoom(), PIN_ZOOM);
    const center = map.getCenter();
    const distance = Math.hypot(center.lat - latitude, center.lng - longitude);
    if (distance > 0.0005 || map.getZoom() < 15) {
      map.flyTo([latitude, longitude], targetZoom, { duration: 0.55 });
    }
  }, [point]);

  return (
    <div className={`relative w-full ${heightClassName}`}>
      <div
        ref={containerRef}
        className="bg-[var(--color-foreground)]/[0.04] z-0 h-full w-full"
        aria-label="Interactive OpenMapTiles store location picker"
      />

      {/* Map / Satellite Switcher (helps sellers locate landmarks & rooftops in Ghana) */}
      <div className="bg-[var(--color-background)]/95 absolute bottom-2.5 left-2.5 z-[400] inline-flex items-center rounded-full border border-[var(--color-border)] p-0.5 shadow-sm backdrop-blur-sm">
        <button
          type="button"
          onClick={() => setLayerStyle('streets')}
          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
            layerStyle === 'streets'
              ? 'bg-foreground text-background'
              : 'hover:text-foreground text-[var(--color-muted)]'
          }`}
        >
          Map
        </button>
        <button
          type="button"
          onClick={() => setLayerStyle('satellite')}
          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
            layerStyle === 'satellite'
              ? 'bg-foreground text-background'
              : 'hover:text-foreground text-[var(--color-muted)]'
          }`}
        >
          Satellite
        </button>
      </div>
    </div>
  );
}
