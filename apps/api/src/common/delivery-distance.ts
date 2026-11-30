export const SAME_CITY_KM = 25;
export const NEARBY_KM = 80;

export function deliveryLimitKm(
  serviceArea: string | null | undefined,
): number | null {
  if (serviceArea === 'SAME_CITY') return SAME_CITY_KM;
  if (serviceArea === 'NEARBY_STATES') return NEARBY_KM;
  return null;
}

export function haversineKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(toLat - fromLat);
  const dLng = toRad(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(fromLat)) * Math.cos(toRad(toLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function toCoord(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export interface DeliveryBand {
  up_to_km: number;
  fee: number;
}

export function parseDeliveryBands(value: unknown): DeliveryBand[] {
  const rows = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? safeJson(value)
      : [];
  const bands: DeliveryBand[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const up = Number((row as { up_to_km?: unknown }).up_to_km);
    const fee = Number((row as { fee?: unknown }).fee);
    if (!Number.isFinite(up) || up <= 0 || up > 2000) continue;
    if (!Number.isFinite(fee) || fee < 0 || fee > 100000) continue;
    bands.push({
      up_to_km: Math.round(up * 10) / 10,
      fee: Math.round(fee * 100) / 100,
    });
  }
  bands.sort((a, b) => a.up_to_km - b.up_to_km);
  return bands.slice(0, 4);
}

function safeJson(value: string): unknown[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function quoteDeliveryFee(input: {
  method?: string | null;
  free?: boolean;
  bands: DeliveryBand[];
  km: number | null;
}): { fee: number; label: string; ready: boolean } {
  if ((input.method || '').toUpperCase() === 'PICKUP') {
    return { fee: 0, label: 'Pickup', ready: true };
  }
  if (input.free) {
    return { fee: 0, label: 'Free delivery', ready: true };
  }
  if (input.bands.length === 0) {
    return { fee: 0, label: 'Not set by the store', ready: true };
  }
  if (input.km == null) {
    const furthest = input.bands[input.bands.length - 1];
    return {
      fee: furthest.fee,
      label: `Delivery (furthest rate, up to ${furthest.up_to_km} km)`,
      ready: true,
    };
  }
  const band =
    input.bands.find((item) => input.km! <= item.up_to_km) ??
    input.bands[input.bands.length - 1];
  return {
    fee: band.fee,
    label:
      band.fee === 0
        ? `Free within ${band.up_to_km} km`
        : `About ${Math.round(input.km)} km, up to ${band.up_to_km} km`,
    ready: true,
  };
}
