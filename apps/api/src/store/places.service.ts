import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface ResolvedPlace {
  latitude: number;
  longitude: number;
  region: string | null;
  city: string | null;
  location_id: string | null;
  area: string | null;
  address: string | null;
}

export interface PlaceHit {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  city: string | null;
  region: string | null;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
  };
}

@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);
  private lastRequestAt = 0;
  private readonly cache = new Map<
    string,
    { at: number; places: PlaceHit[] }
  >();

  constructor(private readonly prisma: PrismaService) {}

  async search(raw: string): Promise<PlaceHit[]> {
    const query = raw.trim().slice(0, 120);
    if (query.length < 3) return [];

    const key = query.toLowerCase();
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.places;

    const wait = 1100 - (Date.now() - this.lastRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.lastRequestAt = Date.now();

    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '6');
    url.searchParams.set('lang', 'en');
    // Bias results toward Ghana without hiding a precise match.
    url.searchParams.set('lat', '7.9465');
    url.searchParams.set('lon', '-1.0232');

    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Verndly/1.0 (https://verndly.com)',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { features?: PhotonFeature[] };
      const places = (body.features ?? [])
        .map((feature) => this.toPlace(feature))
        .filter((place): place is PlaceHit => place != null)
        .filter(
          (place, index, all) =>
            all.findIndex((item) => item.id === place.id) === index,
        );
      if (this.cache.size > 100) {
        const oldest = this.cache.keys().next().value;
        if (oldest) this.cache.delete(oldest);
      }
      this.cache.set(key, { at: Date.now(), places });
      return places;
    } catch (err) {
      this.logger.warn(
        `Place search failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return [];
    }
  }

  async reverse(latitude: number, longitude: number): Promise<ResolvedPlace> {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(latitude));
    url.searchParams.set('lon', String(longitude));
    url.searchParams.set('lang', 'en');

    const empty: ResolvedPlace = {
      latitude,
      longitude,
      region: null,
      city: null,
      location_id: null,
      area: null,
      address: null,
    };

    try {
      const wait = 1100 - (Date.now() - this.lastRequestAt);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.lastRequestAt = Date.now();
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Verndly/1.0 (https://verndly.com)',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return empty;
      const body = (await response.json()) as { features?: PhotonFeature[] };
      const props = body.features?.[0]?.properties ?? {};
      const country = (props.countrycode || props.country || '').toUpperCase();
      if (country && country !== 'GH' && country !== 'GHANA') return empty;

      const locations = await this.prisma.location.findMany({
        select: { id: true, city: true, region: true },
      });
      const regionName = props.state || '';
      const cityName = props.city || props.name || '';
      const matched = this.matchLocation(locations, regionName, cityName);
      const area = this.distinctPlace(
        props.district,
        matched?.city || cityName,
      );
      const addressParts = [
        props.housenumber,
        props.street,
        area,
        matched?.city || props.city,
      ].filter((part): part is string => Boolean(part && part.trim()));
      const address = addressParts
        .filter(
          (part, index, all) =>
            all.findIndex(
              (item) => item.toLowerCase() === part.toLowerCase(),
            ) === index,
        )
        .join(', ');

      return {
        latitude,
        longitude,
        region: matched?.region || null,
        city: matched?.city || null,
        location_id: matched?.id || null,
        area: area || null,
        address: address || null,
      };
    } catch (err) {
      this.logger.warn(
        `Reverse geocode failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return empty;
    }
  }

  private matchLocation(
    locations: { id: string; city: string; region: string }[],
    regionName: string,
    cityName: string,
  ) {
    const regionKey = this.normalizePlace(regionName);
    const cityKey = this.normalizePlace(cityName);
    const inRegion = regionKey
      ? locations.filter(
          (location) => this.normalizePlace(location.region) === regionKey,
        )
      : [];
    const regionLabel = inRegion[0]?.region || null;
    const pool = inRegion.length > 0 ? inRegion : locations;
    const exact = cityKey
      ? pool.find((location) => this.normalizePlace(location.city) === cityKey)
      : undefined;
    if (exact) return { id: exact.id, city: exact.city, region: exact.region };
    const partial =
      cityKey.length >= 4
        ? pool.find((location) => {
            const key = this.normalizePlace(location.city);
            return (
              key.length >= 4 &&
              (key.includes(cityKey) || cityKey.includes(key))
            );
          })
        : undefined;
    if (partial)
      return { id: partial.id, city: partial.city, region: partial.region };
    if (!regionLabel) return null;
    return { id: null, city: null, region: regionLabel };
  }

  private distinctPlace(value: string | undefined, city: string) {
    const text = value?.trim();
    if (!text || this.normalizePlace(text) === this.normalizePlace(city))
      return null;
    return text;
  }

  private normalizePlace(value: string) {
    return value
      .toLowerCase()
      .replace(/\b(region|metropolitan|municipal|district|assembly)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  private toPlace(feature: PhotonFeature): PlaceHit | null {
    const longitude = feature.geometry?.coordinates?.[0];
    const latitude = feature.geometry?.coordinates?.[1];
    if (
      latitude == null ||
      longitude == null ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)
    ) {
      return null;
    }
    const props = feature.properties ?? {};
    const country = (props.countrycode || props.country || '').toUpperCase();
    if (country && country !== 'GH' && country !== 'GHANA') return null;

    const locality = props.city || props.district;
    const parts = [
      props.housenumber,
      props.street,
      props.name,
      locality,
      props.state,
    ].filter((part): part is string => Boolean(part && part.trim()));
    const unique: string[] = [];
    for (const part of parts) {
      if (!unique.some((item) => item.toLowerCase() === part.toLowerCase()))
        unique.push(part);
    }
    const label = unique.join(', ');
    if (!label) return null;

    return {
      id: `${latitude.toFixed(5)},${longitude.toFixed(5)},${label}`,
      label,
      latitude,
      longitude,
      city: locality?.trim() || null,
      region: props.state?.trim() || null,
    };
  }
}
