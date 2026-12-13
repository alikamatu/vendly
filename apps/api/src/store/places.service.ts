import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { haversineKm } from '../common/delivery-distance';
import {
  GHANA_PLACES_GAZETTEER,
  type GhanaPlaceEntry,
} from './ghana-places.data';

export interface ResolvedPlace {
  latitude: number;
  longitude: number;
  region: string | null;
  city: string | null;
  location_id: string | null;
  area: string | null;
  address: string | null;
  source?: 'maptiler' | 'nominatim' | 'photon' | 'coordinates';
}

export interface PlaceHit {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  city: string | null;
  region: string | null;
  area: string | null;
  address: string | null;
  location_id: string | null;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    town?: string;
    village?: string;
    locality?: string;
    district?: string;
    county?: string;
    state?: string;
    country?: string;
    countrycode?: string;
  };
}

interface NominatimAddress {
  house_number?: string;
  road?: string;
  pedestrian?: string;
  neighbourhood?: string;
  quarter?: string;
  suburb?: string;
  city_district?: string;
  borough?: string;
  town?: string;
  village?: string;
  hamlet?: string;
  city?: string;
  municipality?: string;
  county?: string;
  state_district?: string;
  state?: string;
  region?: string;
  country?: string;
  country_code?: string;
}

interface NominatimPlace {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
}

interface MapTilerContextItem {
  id?: string;
  text?: string;
  short_code?: string;
}

interface MapTilerFeature {
  id?: string;
  text?: string;
  place_name?: string;
  place_type?: string[];
  center?: [number, number];
  geometry?: { coordinates?: [number, number] };
  context?: MapTilerContextItem[];
  properties?: {
    country_code?: string;
    short_code?: string;
  };
}

interface LocationRow {
  id: string;
  city: string;
  region: string;
}

const GHANA_BBOX = {
  minLon: -3.26,
  minLat: 4.73,
  maxLon: 1.2,
  maxLat: 11.18,
};

// Common Ghanaian neighborhoods/districts -> parent city/region aliases
const SUBURB_TO_CITY_ALIAS: Record<string, { city: string; region: string }> = {
  legon: { city: 'Accra', region: 'Greater Accra' },
  'north legon': { city: 'Accra', region: 'Greater Accra' },
  'west legon': { city: 'Accra', region: 'Greater Accra' },
  haatso: { city: 'Accra', region: 'Greater Accra' },
  lapaz: { city: 'Accra', region: 'Greater Accra' },
  circle: { city: 'Accra', region: 'Greater Accra' },
  'kwame nkrumah circle': { city: 'Accra', region: 'Greater Accra' },
  kaneshie: { city: 'Accra', region: 'Greater Accra' },
  makola: { city: 'Accra', region: 'Greater Accra' },
  adabraka: { city: 'Accra', region: 'Greater Accra' },
  kokomlemle: { city: 'Accra', region: 'Greater Accra' },
  dzorwulu: { city: 'Accra', region: 'Greater Accra' },
  abelenkpe: { city: 'Accra', region: 'Greater Accra' },
  'roman ridge': { city: 'Accra', region: 'Greater Accra' },
  ridge: { city: 'Accra', region: 'Greater Accra' },
  shiashie: { city: 'Accra', region: 'Greater Accra' },
  kwashieman: { city: 'Accra', region: 'Greater Accra' },
  weija: { city: 'Accra', region: 'Greater Accra' },
  gbawe: { city: 'Accra', region: 'Greater Accra' },
  awoshie: { city: 'Accra', region: 'Greater Accra' },
  oyarifa: { city: 'Adenta', region: 'Greater Accra' },
  abokobi: { city: 'Madina', region: 'Greater Accra' },
  ayawaso: { city: 'Accra', region: 'Greater Accra' },
  ablekuma: { city: 'Accra', region: 'Greater Accra' },
  okaikwei: { city: 'Accra', region: 'Greater Accra' },
  'korle klottey': { city: 'Accra', region: 'Greater Accra' },
  ledzokuku: { city: 'Teshie', region: 'Greater Accra' },
  krowor: { city: 'Nungua', region: 'Greater Accra' },
  sakumono: { city: 'Tema', region: 'Greater Accra' },
  lashibi: { city: 'Tema', region: 'Greater Accra' },
  klagon: { city: 'Tema', region: 'Greater Accra' },
  kpone: { city: 'Tema', region: 'Greater Accra' },
  prampram: { city: 'Tema', region: 'Greater Accra' },
  knust: { city: 'Kumasi', region: 'Ashanti' },
  ayigya: { city: 'Kumasi', region: 'Ashanti' },
  adum: { city: 'Kumasi', region: 'Ashanti' },
  asokwa: { city: 'Kumasi', region: 'Ashanti' },
  ahodwo: { city: 'Kumasi', region: 'Ashanti' },
  santasi: { city: 'Kumasi', region: 'Ashanti' },
  bantama: { city: 'Kumasi', region: 'Ashanti' },
  suame: { city: 'Kumasi', region: 'Ashanti' },
  tafo: { city: 'Kumasi', region: 'Ashanti' },
  kwadaso: { city: 'Kumasi', region: 'Ashanti' },
  nyhiaeso: { city: 'Kumasi', region: 'Ashanti' },
  oforikrom: { city: 'Kumasi', region: 'Ashanti' },
  patasi: { city: 'Kumasi', region: 'Ashanti' },
  kejetia: { city: 'Kumasi', region: 'Ashanti' },
  ucc: { city: 'Cape Coast', region: 'Central' },
};

const USER_AGENT = 'Verndly/1.0 (+https://verndly.com; support@verndly.com)';

@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);
  private lastNominatimAt = 0;
  private locationsCache: { at: number; rows: LocationRow[] } | null = null;
  private readonly searchCache = new Map<
    string,
    { at: number; places: PlaceHit[] }
  >();
  private readonly reverseCache = new Map<
    string,
    { at: number; place: ResolvedPlace }
  >();

  constructor(private readonly prisma: PrismaService) {}

  private async getLocationsCached(): Promise<LocationRow[]> {
    if (
      this.locationsCache &&
      Date.now() - this.locationsCache.at < 10 * 60_000
    ) {
      return this.locationsCache.rows;
    }
    const rows = await this.prisma.location.findMany({
      select: { id: true, city: true, region: true },
    });
    this.locationsCache = { at: Date.now(), rows };
    return rows;
  }

  private async throttleNominatim(): Promise<void> {
    const wait = 1050 - (Date.now() - this.lastNominatimAt);
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    this.lastNominatimAt = Date.now();
  }

  private isInsideGhana(latitude: number, longitude: number): boolean {
    return (
      latitude >= GHANA_BBOX.minLat &&
      latitude <= GHANA_BBOX.maxLat &&
      longitude >= GHANA_BBOX.minLon &&
      longitude <= GHANA_BBOX.maxLon
    );
  }

  private get mapTilerApiKey(): string {
    return (
      process.env.MAPTILER_API_KEY?.trim() ||
      process.env.OPENMAPTILES_API_KEY?.trim() ||
      ''
    );
  }

  private nearestGhanaAnchor(
    latitude: number,
    longitude: number,
  ): GhanaPlaceEntry | null {
    if (!this.isInsideGhana(latitude, longitude)) return null;
    let best: GhanaPlaceEntry | null = null;
    let bestKm = Number.POSITIVE_INFINITY;
    for (const anchor of GHANA_PLACES_GAZETTEER) {
      const km = haversineKm(latitude, longitude, anchor.lat, anchor.lng);
      if (km < bestKm) {
        bestKm = km;
        best = anchor;
      }
    }
    return best;
  }

  async search(raw: string): Promise<PlaceHit[]> {
    const query = raw.trim().slice(0, 120);
    if (query.length < 2) return [];

    const key = query.toLowerCase();
    const cached = this.searchCache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.places;

    const locations = await this.getLocationsCached();
    const collected: PlaceHit[] = [];

    // Local Ghana gazetteer hits (fast, covers estates/suburbs/markets often missing from OSM)
    const localHits = this.searchLocalAnchors(query, locations);

    // Tier 1: MapTiler / OpenMapTiles Geocoding (OSM + GeoNames + Wikidata + OpenAddresses)
    // runs in parallel with Photon when MAPTILER_API_KEY is configured.
    if (this.mapTilerApiKey) {
      const [mapTilerHits, photonHits] = await Promise.all([
        this.searchMapTiler(query, locations),
        this.searchPhoton(query, locations),
      ]);
      collected.push(...mapTilerHits, ...photonHits);
    } else {
      const photonHits = await this.searchPhoton(query, locations);
      collected.push(...photonHits);
    }

    // Tier 2: Nominatim (countrycodes=gh) fallback / enrichment when external hits are sparse
    if (collected.length < 3) {
      const nominatimHits = await this.searchNominatim(query, locations);
      collected.push(...nominatimHits);
    }

    // Blend curated Ghana gazetteer matches so places missing from OSM are always discoverable
    const merged =
      localHits.length > 0 && collected.length > 0
        ? [...localHits.slice(0, 3), ...collected, ...localHits.slice(3)]
        : [...collected, ...localHits];

    const deduped = this.dedupeHits(merged).slice(0, 8);

    if (this.searchCache.size > 200) {
      const oldest = this.searchCache.keys().next().value;
      if (oldest) this.searchCache.delete(oldest);
    }
    this.searchCache.set(key, { at: Date.now(), places: deduped });
    return deduped;
  }

  private async searchMapTiler(
    query: string,
    locations: LocationRow[],
  ): Promise<PlaceHit[]> {
    const apiKey = this.mapTilerApiKey;
    if (!apiKey) return [];

    const url = new URL(
      `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json`,
    );
    url.searchParams.set('country', 'gh');
    url.searchParams.set(
      'bbox',
      `${GHANA_BBOX.minLon},${GHANA_BBOX.minLat},${GHANA_BBOX.maxLon},${GHANA_BBOX.maxLat}`,
    );
    url.searchParams.set('autocomplete', 'true');
    url.searchParams.set('limit', '8');
    url.searchParams.set('language', 'en');
    url.searchParams.set('key', apiKey);

    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { features?: MapTilerFeature[] };
      return (body.features ?? [])
        .map((feature) => this.mapTilerFeatureToHit(feature, locations))
        .filter((place): place is PlaceHit => place != null);
    } catch (err) {
      this.logger.warn(
        `MapTiler search failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return [];
    }
  }

  private async searchPhoton(
    query: string,
    locations: LocationRow[],
  ): Promise<PlaceHit[]> {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '8');
    url.searchParams.set('lang', 'en');
    url.searchParams.set(
      'bbox',
      `${GHANA_BBOX.minLon},${GHANA_BBOX.minLat},${GHANA_BBOX.maxLon},${GHANA_BBOX.maxLat}`,
    );
    url.searchParams.set('lat', '7.9465');
    url.searchParams.set('lon', '-1.0232');

    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { features?: PhotonFeature[] };
      return (body.features ?? [])
        .map((feature) => this.photonFeatureToHit(feature, locations))
        .filter((place): place is PlaceHit => place != null);
    } catch (err) {
      this.logger.warn(
        `Photon search failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return [];
    }
  }

  private async searchNominatim(
    query: string,
    locations: LocationRow[],
  ): Promise<PlaceHit[]> {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('countrycodes', 'gh');
    url.searchParams.set('limit', '8');
    url.searchParams.set('accept-language', 'en');

    try {
      await this.throttleNominatim();
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return [];
      const rows = (await response.json()) as NominatimPlace[];
      if (!Array.isArray(rows)) return [];
      return rows
        .map((row) => this.nominatimToHit(row, locations))
        .filter((place): place is PlaceHit => place != null);
    } catch (err) {
      this.logger.warn(
        `Nominatim search failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return [];
    }
  }

  private searchLocalAnchors(
    query: string,
    locations: LocationRow[],
  ): PlaceHit[] {
    const q = this.normalizePlace(query);
    if (!q) return [];

    const scored: Array<{ score: number; entry: GhanaPlaceEntry }> = [];
    for (const entry of GHANA_PLACES_GAZETTEER) {
      const nameNorm = this.normalizePlace(entry.name);
      const cityNorm = this.normalizePlace(entry.city);
      const regionNorm = this.normalizePlace(entry.region);
      const aliasNorms = (entry.aliases ?? []).map((a) =>
        this.normalizePlace(a),
      );

      let score = 0;
      if (nameNorm === q || aliasNorms.includes(q)) score = 100;
      else if (
        nameNorm.startsWith(q) ||
        aliasNorms.some((a) => a.startsWith(q))
      ) {
        score = 80;
      } else if (cityNorm === q) score = 70;
      else if (cityNorm.startsWith(q)) score = 60;
      else if (nameNorm.includes(q) || aliasNorms.some((a) => a.includes(q))) {
        score = 50;
      } else if (
        q.length >= 3 &&
        (regionNorm.startsWith(q) || q.includes(nameNorm))
      ) {
        score = 30;
      }

      if (score > 0) {
        scored.push({ score, entry });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, 6).map(({ entry }) => {
      const matched = this.matchLocation(
        locations,
        entry.region,
        [entry.city, entry.name],
        entry.lat,
        entry.lng,
      );
      const city = matched?.city || entry.city;
      const region = matched?.region || entry.region;
      const area = this.distinctPlace(entry.name, city);
      const label = this.joinUnique([area || entry.name, city, region]);
      return {
        id: `${entry.lat.toFixed(5)},${entry.lng.toFixed(5)},${label}`,
        label,
        latitude: entry.lat,
        longitude: entry.lng,
        city,
        region,
        area,
        address: label,
        location_id: matched?.id || null,
      };
    });
  }

  async reverse(latitude: number, longitude: number): Promise<ResolvedPlace> {
    const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
    const cached = this.reverseCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30 * 60_000) {
      return cached.place;
    }

    const locations = await this.getLocationsCached();
    const empty: ResolvedPlace = {
      latitude,
      longitude,
      region: null,
      city: null,
      location_id: null,
      area: null,
      address: null,
    };

    // Tier 0: MapTiler / OpenMapTiles reverse geocoding when MAPTILER_API_KEY is configured
    const fromMapTiler = this.mapTilerApiKey
      ? await this.reverseMapTiler(latitude, longitude, locations)
      : null;
    if (fromMapTiler && (fromMapTiler.location_id || fromMapTiler.region)) {
      this.storeReverseCache(cacheKey, fromMapTiler);
      return fromMapTiler;
    }

    // Tier 1: Nominatim reverse (richest Ghana addressdetails)
    const fromNominatim = await this.reverseNominatim(
      latitude,
      longitude,
      locations,
    );
    if (fromNominatim && (fromNominatim.location_id || fromNominatim.region)) {
      this.storeReverseCache(cacheKey, fromNominatim);
      return fromNominatim;
    }

    // Tier 2: Photon reverse fallback
    const fromPhoton = await this.reversePhoton(latitude, longitude, locations);
    if (fromPhoton && (fromPhoton.location_id || fromPhoton.region)) {
      this.storeReverseCache(cacheKey, fromPhoton);
      return fromPhoton;
    }

    // Tier 3: Nearest Ghana gazetteer fallback (guarantees a match inside Ghana)
    const nearest = this.nearestGhanaAnchor(latitude, longitude);
    if (nearest) {
      const matched = this.matchLocation(
        locations,
        nearest.region,
        [nearest.city, nearest.name],
        latitude,
        longitude,
      );
      const region = matched?.region || nearest.region;
      const city = matched?.city || nearest.city;
      const nearestArea = this.distinctPlace(nearest.name, city);
      const area =
        fromMapTiler?.area ||
        fromNominatim?.area ||
        fromPhoton?.area ||
        nearestArea;
      const address =
        fromMapTiler?.address ||
        fromNominatim?.address ||
        fromPhoton?.address ||
        this.joinUnique([area, city, region]);
      const resolved: ResolvedPlace = {
        latitude,
        longitude,
        region,
        city,
        location_id: matched?.id || null,
        area: area || null,
        address,
        source: 'coordinates',
      };
      this.storeReverseCache(cacheKey, resolved);
      return resolved;
    }

    return fromMapTiler ?? fromNominatim ?? fromPhoton ?? empty;
  }

  private async reverseMapTiler(
    latitude: number,
    longitude: number,
    locations: LocationRow[],
  ): Promise<ResolvedPlace | null> {
    const apiKey = this.mapTilerApiKey;
    if (!apiKey) return null;

    const url = new URL(
      `https://api.maptiler.com/geocoding/${longitude},${latitude}.json`,
    );
    url.searchParams.set('country', 'gh');
    url.searchParams.set('limit', '1');
    url.searchParams.set('language', 'en');
    url.searchParams.set('key', apiKey);

    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { features?: MapTilerFeature[] };
      const feature = body.features?.[0];
      if (!feature) return null;
      const hit = this.mapTilerFeatureToHit(feature, locations);
      if (!hit) return null;

      return {
        latitude,
        longitude,
        region: hit.region,
        city: hit.city,
        location_id: hit.location_id,
        area: hit.area,
        address: hit.address,
        source: 'maptiler',
      };
    } catch (err) {
      this.logger.warn(
        `MapTiler reverse failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return null;
    }
  }

  private storeReverseCache(key: string, place: ResolvedPlace) {
    if (this.reverseCache.size > 300) {
      const oldest = this.reverseCache.keys().next().value;
      if (oldest) this.reverseCache.delete(oldest);
    }
    this.reverseCache.set(key, { at: Date.now(), place });
  }

  private async reverseNominatim(
    latitude: number,
    longitude: number,
    locations: LocationRow[],
  ): Promise<ResolvedPlace | null> {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(latitude));
    url.searchParams.set('lon', String(longitude));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('zoom', '18');
    url.searchParams.set('accept-language', 'en');

    try {
      await this.throttleNominatim();
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as NominatimPlace;
      const addr = body.address ?? {};
      const country = (addr.country_code || addr.country || '').toUpperCase();
      if (country && country !== 'GH' && country !== 'GHANA') return null;

      const regionName = addr.state || addr.region || '';
      const cityCandidates = [
        addr.city,
        addr.town,
        addr.village,
        addr.suburb,
        addr.neighbourhood,
        addr.city_district,
        addr.municipality,
        addr.county,
        addr.state_district,
        body.name,
      ].filter((v): v is string => Boolean(v && v.trim()));

      const matched = this.matchLocation(
        locations,
        regionName,
        cityCandidates,
        latitude,
        longitude,
      );
      const city = matched?.city || addr.city || addr.town || null;
      const region =
        matched?.region || this.cleanRegionName(regionName) || null;
      const rawArea =
        addr.neighbourhood ||
        addr.quarter ||
        addr.suburb ||
        addr.city_district ||
        addr.village ||
        undefined;
      const area = this.distinctPlace(rawArea, city || '');
      const street = addr.road || addr.pedestrian;
      const address = this.joinUnique([
        body.name && body.name !== street && body.name !== area
          ? body.name
          : undefined,
        addr.house_number && street ? `${addr.house_number} ${street}` : street,
        area || undefined,
        city || undefined,
        region || undefined,
      ]);

      return {
        latitude,
        longitude,
        region,
        city,
        location_id: matched?.id || null,
        area: area || null,
        address: address || body.display_name || null,
        source: 'nominatim',
      };
    } catch (err) {
      this.logger.warn(
        `Nominatim reverse failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return null;
    }
  }

  private async reversePhoton(
    latitude: number,
    longitude: number,
    locations: LocationRow[],
  ): Promise<ResolvedPlace | null> {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(latitude));
    url.searchParams.set('lon', String(longitude));
    url.searchParams.set('lang', 'en');

    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { features?: PhotonFeature[] };
      const props = body.features?.[0]?.properties ?? {};
      const country = (props.countrycode || props.country || '').toUpperCase();
      if (country && country !== 'GH' && country !== 'GHANA') return null;

      const regionName = props.state || '';
      const cityCandidates = [
        props.city,
        props.town,
        props.village,
        props.district,
        props.locality,
        props.county,
        props.name,
      ].filter((v): v is string => Boolean(v && v.trim()));

      const matched = this.matchLocation(
        locations,
        regionName,
        cityCandidates,
        latitude,
        longitude,
      );
      const city = matched?.city || props.city || props.town || null;
      const region =
        matched?.region || this.cleanRegionName(regionName) || null;
      const area = this.distinctPlace(
        props.locality || props.district || props.name,
        city || '',
      );
      const address = this.joinUnique([
        props.housenumber && props.street
          ? `${props.housenumber} ${props.street}`
          : props.street,
        area || undefined,
        city || undefined,
        region || undefined,
      ]);

      return {
        latitude,
        longitude,
        region,
        city,
        location_id: matched?.id || null,
        area: area || null,
        address: address || null,
        source: 'photon',
      };
    } catch (err) {
      this.logger.warn(
        `Photon reverse failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return null;
    }
  }

  /**
   * Resolves a valid `Location` row from an explicit `location_id`, OSM
   * `(region, city)`, or `(latitude, longitude)`, upserting a Ghana location
   * row if the table does not have that exact city yet so sellers are never
   * blocked on an unseeded town.
   */
  async resolveOrCreateLocation(input: {
    location_id?: string | null;
    region?: string | null;
    city?: string | null;
    area?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  }): Promise<LocationRow | null> {
    if (input.location_id) {
      const existing = await this.prisma.location.findUnique({
        where: { id: input.location_id },
        select: { id: true, city: true, region: true },
      });
      if (existing) return existing;
    }

    const locations = await this.getLocationsCached();
    const candidates = [input.city, input.area].filter((v): v is string =>
      Boolean(v && v.trim()),
    );
    const matched = this.matchLocation(
      locations,
      input.region || '',
      candidates,
      input.latitude ?? undefined,
      input.longitude ?? undefined,
    );
    if (matched?.id && matched.city && matched.region) {
      return { id: matched.id, city: matched.city, region: matched.region };
    }

    // Derive clean city + region from input or nearest Ghana anchor, then upsert
    const nearest =
      input.latitude != null && input.longitude != null
        ? this.nearestGhanaAnchor(input.latitude, input.longitude)
        : null;
    const region =
      matched?.region ||
      this.cleanRegionName(input.region || '') ||
      nearest?.region ||
      null;
    const city = (input.city || '').trim() || nearest?.city || null;

    if (!region || !city) return null;

    const slug = `ghana-${region}-${city}`
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');

    const upserted = await this.prisma.location.upsert({
      where: { slug },
      update: {},
      create: {
        country: 'Ghana',
        region,
        city,
        slug,
      },
      select: { id: true, city: true, region: true },
    });
    // Invalidate cached list so subsequent calls see the new row
    this.locationsCache = null;
    return upserted;
  }

  private matchLocation(
    locations: LocationRow[],
    regionName: string,
    cityCandidates: string[],
    latitude?: number,
    longitude?: number,
  ): { id: string | null; city: string | null; region: string | null } | null {
    const regionKey = this.normalizePlace(regionName);
    const inRegion = regionKey
      ? locations.filter(
          (location) => this.normalizePlace(location.region) === regionKey,
        )
      : [];
    const pool = inRegion.length > 0 ? inRegion : locations;

    // 1. Exact city match across all OSM address candidates
    for (const candidate of cityCandidates) {
      const key = this.normalizePlace(candidate);
      if (!key) continue;
      const exact = pool.find((loc) => this.normalizePlace(loc.city) === key);
      if (exact) return exact;
    }

    // 2. Suburb/district alias match (e.g. Legon -> Accra, KNUST -> Kumasi, Tema Community -> Tema)
    for (const candidate of cityCandidates) {
      const key = this.normalizePlace(candidate);
      if (!key) continue;
      if (key.startsWith('community ') || key.startsWith('tema ')) {
        const tema = locations.find(
          (loc) => this.normalizePlace(loc.city) === 'tema',
        );
        if (tema) return tema;
      }
      const alias = SUBURB_TO_CITY_ALIAS[key];
      if (alias) {
        const aliasRow = locations.find(
          (loc) =>
            this.normalizePlace(loc.city) === this.normalizePlace(alias.city) &&
            this.normalizePlace(loc.region) ===
              this.normalizePlace(alias.region),
        );
        if (aliasRow) return aliasRow;
        return { id: null, city: alias.city, region: alias.region };
      }
    }

    // 3. Partial containment match across candidates
    for (const candidate of cityCandidates) {
      const key = this.normalizePlace(candidate);
      if (key.length < 3) continue;
      const partial = pool.find((loc) => {
        const locKey = this.normalizePlace(loc.city);
        return (
          locKey.length >= 3 && (locKey.includes(key) || key.includes(locKey))
        );
      });
      if (partial) return partial;
    }

    // 4. Coordinate-based nearest Ghana city anchor fallback
    if (
      latitude != null &&
      longitude != null &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude)
    ) {
      const anchor = this.nearestGhanaAnchor(latitude, longitude);
      if (anchor) {
        const anchorRow =
          locations.find(
            (loc) =>
              this.normalizePlace(loc.city) ===
                this.normalizePlace(anchor.city) &&
              this.normalizePlace(loc.region) ===
                this.normalizePlace(anchor.region),
          ) ??
          locations.find(
            (loc) =>
              this.normalizePlace(loc.region) ===
              this.normalizePlace(anchor.region),
          );
        if (anchorRow) return anchorRow;
        return { id: null, city: anchor.city, region: anchor.region };
      }
    }

    // 5. Fallback to first city in the matched region (so region is never lost)
    if (inRegion.length > 0) {
      return inRegion[0];
    }

    return null;
  }

  private photonFeatureToHit(
    feature: PhotonFeature,
    locations: LocationRow[],
  ): PlaceHit | null {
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
    if (!this.isInsideGhana(latitude, longitude)) return null;

    const cityCandidates = [
      props.city,
      props.town,
      props.village,
      props.district,
      props.locality,
      props.county,
      props.name,
    ].filter((v): v is string => Boolean(v && v.trim()));

    const matched = this.matchLocation(
      locations,
      props.state || '',
      cityCandidates,
      latitude,
      longitude,
    );
    const city = matched?.city || props.city || props.town || null;
    const region =
      matched?.region || this.cleanRegionName(props.state || '') || null;
    const area = this.distinctPlace(
      props.locality || props.district || props.name,
      city || '',
    );

    const label = this.joinUnique([
      props.name,
      props.housenumber && props.street
        ? `${props.housenumber} ${props.street}`
        : props.street,
      area || undefined,
      city || undefined,
      region || undefined,
    ]);
    if (!label) return null;

    return {
      id: `${latitude.toFixed(5)},${longitude.toFixed(5)},${label}`,
      label,
      latitude,
      longitude,
      city,
      region,
      area,
      address: label,
      location_id: matched?.id || null,
    };
  }

  private nominatimToHit(
    row: NominatimPlace,
    locations: LocationRow[],
  ): PlaceHit | null {
    const latitude = Number(row.lat);
    const longitude = Number(row.lon);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !this.isInsideGhana(latitude, longitude)
    ) {
      return null;
    }
    const addr = row.address ?? {};
    const country = (addr.country_code || addr.country || '').toUpperCase();
    if (country && country !== 'GH' && country !== 'GHANA') return null;

    const regionName = addr.state || addr.region || '';
    const cityCandidates = [
      addr.city,
      addr.town,
      addr.village,
      addr.suburb,
      addr.neighbourhood,
      addr.city_district,
      addr.municipality,
      addr.county,
      row.name,
    ].filter((v): v is string => Boolean(v && v.trim()));

    const matched = this.matchLocation(
      locations,
      regionName,
      cityCandidates,
      latitude,
      longitude,
    );
    const city = matched?.city || addr.city || addr.town || null;
    const region = matched?.region || this.cleanRegionName(regionName) || null;
    const area = this.distinctPlace(
      addr.neighbourhood ||
        addr.quarter ||
        addr.suburb ||
        addr.city_district ||
        addr.village,
      city || '',
    );
    const street = addr.road || addr.pedestrian;
    const label = this.joinUnique([
      row.name && row.name !== street && row.name !== area
        ? row.name
        : undefined,
      addr.house_number && street ? `${addr.house_number} ${street}` : street,
      area || undefined,
      city || undefined,
      region || undefined,
    ]);
    if (!label) return null;

    return {
      id: `${latitude.toFixed(5)},${longitude.toFixed(5)},${label}`,
      label,
      latitude,
      longitude,
      city,
      region,
      area,
      address: label,
      location_id: matched?.id || null,
    };
  }

  private mapTilerFeatureToHit(
    feature: MapTilerFeature,
    locations: LocationRow[],
  ): PlaceHit | null {
    const coords = feature.center ?? feature.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    const [longitude, latitude] = coords;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !this.isInsideGhana(latitude, longitude)
    ) {
      return null;
    }

    const ctx = feature.context ?? [];
    const findCtx = (prefixes: string[]) =>
      ctx.find((item) =>
        prefixes.some((p) => (item.id || '').toLowerCase().startsWith(p)),
      );

    const countryCtx = findCtx(['country.']);
    const countryCode = (
      feature.properties?.country_code ||
      countryCtx?.short_code ||
      countryCtx?.text ||
      ''
    ).toUpperCase();
    if (countryCode && countryCode !== 'GH' && countryCode !== 'GHANA') {
      return null;
    }

    const regionName =
      findCtx(['region.', 'state.'])?.text ||
      findCtx(['subregion.'])?.text ||
      '';
    const municipality =
      findCtx(['municipality.', 'city.', 'place.'])?.text || '';
    const county = findCtx(['county.', 'district.'])?.text || '';
    const locality =
      findCtx(['neighbourhood.', 'neighborhood.', 'locality.', 'suburb.'])
        ?.text || '';

    const primaryText = (feature.text || '').trim();
    const cityCandidates = [municipality, county, locality, primaryText].filter(
      (v): v is string => Boolean(v && v.trim()),
    );

    const matched = this.matchLocation(
      locations,
      regionName,
      cityCandidates,
      latitude,
      longitude,
    );
    const city = matched?.city || municipality || county || null;
    const region = matched?.region || this.cleanRegionName(regionName) || null;
    const area = this.distinctPlace(locality || primaryText, city || '');

    const cleanPlaceName = (feature.place_name || '')
      .replace(/,\s*Ghana\s*$/i, '')
      .trim();
    const label =
      this.joinUnique([
        primaryText && primaryText !== area ? primaryText : undefined,
        area || undefined,
        city || undefined,
        region || undefined,
      ]) || cleanPlaceName;

    if (!label) return null;

    return {
      id: `${latitude.toFixed(5)},${longitude.toFixed(5)},${label}`,
      label,
      latitude,
      longitude,
      city,
      region,
      area,
      address: label,
      location_id: matched?.id || null,
    };
  }

  private dedupeHits(hits: PlaceHit[]): PlaceHit[] {
    const out: PlaceHit[] = [];
    for (const hit of hits) {
      const exists = out.some(
        (existing) =>
          existing.label.toLowerCase() === hit.label.toLowerCase() ||
          (Math.abs(existing.latitude - hit.latitude) < 0.0005 &&
            Math.abs(existing.longitude - hit.longitude) < 0.0005),
      );
      if (!exists) out.push(hit);
    }
    return out;
  }

  private joinUnique(parts: Array<string | undefined | null>): string {
    const unique: string[] = [];
    for (const raw of parts) {
      const trimmed = raw?.trim();
      if (!trimmed) continue;
      if (!unique.some((u) => u.toLowerCase() === trimmed.toLowerCase())) {
        unique.push(trimmed);
      }
    }
    return unique.join(', ');
  }

  private cleanRegionName(value: string): string {
    return value.replace(/\s+region$/i, '').trim();
  }

  private distinctPlace(value: string | undefined, city: string) {
    const text = value?.trim();
    if (!text || this.normalizePlace(text) === this.normalizePlace(city)) {
      return null;
    }
    return text;
  }

  private normalizePlace(value: string) {
    return value
      .toLowerCase()
      .replace(/\b(region|metropolitan|municipal|district|assembly)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
}
