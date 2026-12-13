import { PlacesService } from './places.service';

const SEEDED_LOCATIONS = [
  { id: 'loc-accra', city: 'Accra', region: 'Greater Accra' },
  { id: 'loc-tema', city: 'Tema', region: 'Greater Accra' },
  { id: 'loc-madina', city: 'Madina', region: 'Greater Accra' },
  { id: 'loc-kumasi', city: 'Kumasi', region: 'Ashanti' },
  { id: 'loc-takoradi', city: 'Takoradi', region: 'Western' },
  { id: 'loc-ho', city: 'Ho', region: 'Volta' },
  { id: 'loc-tamale', city: 'Tamale', region: 'Northern' },
];

function makePrismaMock() {
  return {
    location: {
      findMany: jest.fn().mockResolvedValue(SEEDED_LOCATIONS),
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          SEEDED_LOCATIONS.find((l) => l.id === where.id) ?? null,
        ),
      ),
      upsert: jest.fn(
        ({
          create,
        }: {
          where: { slug: string };
          create: { city: string; region: string; slug: string };
        }) =>
          Promise.resolve({
            id: `loc-${create.slug}`,
            city: create.city,
            region: create.region,
          }),
      ),
    },
  };
}

describe('PlacesService', () => {
  const originalFetch = global.fetch;
  const originalMapTilerKey = process.env.MAPTILER_API_KEY;
  const originalOmtKey = process.env.OPENMAPTILES_API_KEY;

  beforeEach(() => {
    delete process.env.MAPTILER_API_KEY;
    delete process.env.OPENMAPTILES_API_KEY;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalMapTilerKey !== undefined) {
      process.env.MAPTILER_API_KEY = originalMapTilerKey;
    } else {
      delete process.env.MAPTILER_API_KEY;
    }
    if (originalOmtKey !== undefined) {
      process.env.OPENMAPTILES_API_KEY = originalOmtKey;
    } else {
      delete process.env.OPENMAPTILES_API_KEY;
    }
    jest.restoreAllMocks();
  });

  describe('search', () => {
    it('supports 2-character Ghana city queries (e.g. "Ho") and sends Ghana bbox to Photon', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            features: [
              {
                geometry: { coordinates: [0.4713, 6.6008] },
                properties: {
                  countrycode: 'GH',
                  name: 'Ho Central Market',
                  city: 'Ho',
                  state: 'Volta Region',
                },
              },
              {
                geometry: { coordinates: [0.475, 6.612] },
                properties: {
                  countrycode: 'GH',
                  name: 'Ho Technical University',
                  city: 'Ho',
                  state: 'Volta',
                },
              },
              {
                geometry: { coordinates: [0.468, 6.598] },
                properties: {
                  countrycode: 'GH',
                  name: 'Ho Bankoe',
                  city: 'Ho',
                  state: 'Volta',
                },
              },
            ],
          }),
      });
      global.fetch = fetchMock;

      const hits = await service.search('Ho');

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const calledUrl = String(fetchMock.mock.calls[0][0]);
      expect(calledUrl).toContain('photon.komoot.io');
      expect(calledUrl).toContain('bbox=-3.26%2C4.73%2C1.2%2C11.18');

      expect(hits.length).toBeGreaterThanOrEqual(3);
      expect(
        hits.some((h) => h.city === 'Ho' && h.location_id === 'loc-ho'),
      ).toBe(true);
    });

    it('falls back to Nominatim when Photon returns fewer than 3 Ghana results', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const fetchMock = jest
        .fn()
        // Photon returns 0 hits
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ features: [] }),
        })
        // Nominatim returns East Legon hit
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                lat: '5.6358',
                lon: '-0.1614',
                name: 'East Legon',
                display_name: 'East Legon, Accra, Greater Accra Region, Ghana',
                address: {
                  country_code: 'gh',
                  suburb: 'East Legon',
                  city: 'Accra',
                  state: 'Greater Accra Region',
                },
              },
            ]),
        });
      global.fetch = fetchMock;

      const hits = await service.search('East Legon');

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[1][0])).toContain(
        'nominatim.openstreetmap.org/search',
      );
      expect(String(fetchMock.mock.calls[1][0])).toContain('countrycodes=gh');
      expect(hits.length).toBeGreaterThanOrEqual(1);
      expect(hits[0]).toMatchObject({
        city: 'Accra',
        region: 'Greater Accra',
        area: 'East Legon',
        location_id: 'loc-accra',
      });
    });

    it('falls back to local Ghana anchors when both Photon and Nominatim fail', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      global.fetch = jest.fn().mockRejectedValue(new Error('network down'));

      const hits = await service.search('Kumasi');

      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]).toMatchObject({
        city: 'Kumasi',
        region: 'Ashanti',
        location_id: 'loc-kumasi',
      });
    });

    it('finds Ghanaian estates/markets missing from OSM via the built-in Ghana gazetteer', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ features: [] }),
      });

      const hits = await service.search('Ashaley Botwe');

      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]).toMatchObject({
        area: 'Ashaley Botwe',
        city: 'Accra',
        region: 'Greater Accra',
        location_id: 'loc-accra',
      });
    });

    it('queries MapTiler (OpenMapTiles) Geocoding API when MAPTILER_API_KEY is configured', async () => {
      process.env.MAPTILER_API_KEY = 'test-maptiler-key';
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const fetchMock = jest.fn((url: URL | string) => {
        const href = String(url);
        if (href.includes('api.maptiler.com/geocoding')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                features: [
                  {
                    text: 'Adjiringanor',
                    place_name: 'Adjiringanor, Accra, Greater Accra, Ghana',
                    center: [-0.1355, 5.6525],
                    context: [
                      { id: 'municipality.1', text: 'Accra' },
                      { id: 'region.2', text: 'Greater Accra Region' },
                      { id: 'country.3', short_code: 'gh', text: 'Ghana' },
                    ],
                  },
                ],
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ features: [] }),
        });
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      const hits = await service.search('Adjiringanor');

      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).includes('api.maptiler.com/geocoding/Adjiringanor.json'),
        ),
      ).toBe(true);
      expect(hits[0]).toMatchObject({
        area: 'Adjiringanor',
        city: 'Accra',
        region: 'Greater Accra',
        location_id: 'loc-accra',
      });
    });
  });

  describe('reverse', () => {
    it('resolves Ghanaian suburbs via Nominatim and maps alias to seeded city', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            name: 'KNUST Campus',
            display_name: 'KNUST, Ashanti Region, Ghana',
            address: {
              country_code: 'gh',
              road: 'Accra Road',
              suburb: 'KNUST',
              state: 'Ashanti Region',
            },
          }),
      });

      const place = await service.reverse(6.6745, -1.5716);

      expect(place).toMatchObject({
        city: 'Kumasi',
        region: 'Ashanti',
        location_id: 'loc-kumasi',
        area: 'KNUST',
        source: 'nominatim',
      });
      expect(place.address).toContain('KNUST');
    });

    it('falls back to Photon and then to nearest Ghana anchor when upstream geocoders fail', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      global.fetch = jest.fn().mockRejectedValue(new Error('timeout'));

      // Coordinates in East Legon, Accra
      const place = await service.reverse(5.6358, -0.1614);

      expect(place).toMatchObject({
        city: 'Accra',
        region: 'Greater Accra',
        area: 'East Legon',
        location_id: 'loc-accra',
        source: 'coordinates',
      });
      expect(place.address).toBe('East Legon, Accra, Greater Accra');
    });

    it('uses MapTiler (OpenMapTiles) reverse geocoding first when MAPTILER_API_KEY is configured', async () => {
      process.env.MAPTILER_API_KEY = 'test-maptiler-key';
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            features: [
              {
                text: 'Spintex Road',
                place_name: 'Spintex Road, Accra, Greater Accra, Ghana',
                center: [-0.1017, 5.6317],
                context: [
                  { id: 'neighbourhood.1', text: 'Spintex' },
                  { id: 'municipality.2', text: 'Accra' },
                  { id: 'region.3', text: 'Greater Accra Region' },
                  { id: 'country.4', short_code: 'gh', text: 'Ghana' },
                ],
              },
            ],
          }),
      });
      global.fetch = fetchMock;

      const place = await service.reverse(5.6317, -0.1017);

      expect(String(fetchMock.mock.calls[0][0])).toContain(
        'api.maptiler.com/geocoding/-0.1017,5.6317.json',
      );
      expect(place).toMatchObject({
        city: 'Accra',
        region: 'Greater Accra',
        area: 'Spintex',
        location_id: 'loc-accra',
        source: 'maptiler',
      });
    });
  });

  describe('resolveOrCreateLocation', () => {
    it('matches a seeded Ghana city by alias or coordinates without upserting', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const resolved = await service.resolveOrCreateLocation({
        region: 'Greater Accra Region',
        city: 'Legon',
        latitude: 5.6506,
        longitude: -0.1869,
      });

      expect(resolved).toEqual({
        id: 'loc-accra',
        city: 'Accra',
        region: 'Greater Accra',
      });
      expect(prisma.location.upsert).not.toHaveBeenCalled();
    });

    it('upserts a new Ghana location row when an unseeded Ghanaian town is selected on OSM', async () => {
      const prisma = makePrismaMock();
      const service = new PlacesService(prisma as any);

      const resolved = await service.resolveOrCreateLocation({
        region: 'Eastern Region',
        city: 'Aburi',
        latitude: 5.848,
        longitude: -0.1745,
      });

      expect(prisma.location.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { slug: 'ghana-eastern-aburi' },
          create: {
            country: 'Ghana',
            region: 'Eastern',
            city: 'Aburi',
            slug: 'ghana-eastern-aburi',
          },
        }),
      );
      expect(resolved).toEqual({
        id: 'loc-ghana-eastern-aburi',
        city: 'Aburi',
        region: 'Eastern',
      });
    });
  });
});
