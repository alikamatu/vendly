import { BadRequestException } from '@nestjs/common';
import { normalizeBuyerSearchPlan } from './gemini.service';
import {
  buildBrowseUrl,
  BuyerSearchService,
  extractFallbackSearchPlan,
  productFitsAudience,
} from './buyer-search.service';

describe('BuyerSearchService & parsers', () => {
  const categories = ['Electronics', 'Fashion', 'Home & Living', 'Beauty'];

  describe('normalizeBuyerSearchPlan', () => {
    it('normalizes structured AI filters, intent, subcategory, brand, and swaps inverted price bounds', () => {
      const plan = normalizeBuyerSearchPlan(
        {
          intent: 'shop',
          summary:
            'Looking for brand new headphones between GH₵ 150 and GH₵ 350.',
          follow_ups: ['Under GH₵ 250', 'Wireless only'],
          keywords: ['Headphones', 'earbuds', 'headphones'],
          category: 'electronics',
          subcategory: 'audio & headphones',
          brand: 'Sony',
          min_price: 350,
          max_price: 150,
          condition: 'NEW',
          sort: 'price_asc',
          in_stock_only: true,
        },
        categories,
      );

      expect(plan).toEqual({
        intent: 'shop',
        summary:
          'Looking for brand new headphones between GH₵ 150 and GH₵ 350.',
        follow_ups: ['Under GH₵ 250', 'Wireless only'],
        filters: {
          keywords: ['headphones', 'earbuds'],
          category: 'Electronics',
          subcategory: 'Audio & Headphones',
          brand: 'Sony',
          min_price: 150,
          max_price: 350,
          condition: 'new',
          sort: 'price_asc',
          in_stock_only: true,
        },
      });
    });

    it('returns null category when unrecognized instead of over-filtering', () => {
      const plan = normalizeBuyerSearchPlan(
        {
          summary: 'Gift ideas under GH₵ 200.',
          keywords: ['gift', 'perfume'],
          category: 'Gifts & Novelties',
          max_price: 200,
          condition: null,
          sort: 'unknown',
          in_stock_only: true,
        },
        categories,
      );

      expect(plan.intent).toBe('shop');
      expect(plan.filters.category).toBeNull();
      expect(plan.filters.sort).toBe('newest');
      expect(plan.filters.max_price).toBe(200);
    });

    it('preserves casual chat intent cleanly', () => {
      const plan = normalizeBuyerSearchPlan(
        {
          intent: 'chat',
          summary: 'Hey there! Doing great — how can I help you shop today?',
          follow_ups: ['Best deals right now', 'Laptops in stock'],
          keywords: [],
          category: null,
        },
        categories,
      );

      expect(plan.intent).toBe('chat');
      expect(plan.follow_ups).toEqual([
        'Best deals right now',
        'Laptops in stock',
      ]);
      expect(plan.filters.keywords).toEqual([]);
    });
  });

  describe('extractFallbackSearchPlan', () => {
    it('handles casual greetings conversationally without forcing a shop search', () => {
      const plan = extractFallbackSearchPlan('Hey how are you?', categories);

      expect(plan.intent).toBe('chat');
      expect(plan.summary.length).toBeGreaterThan(15);
      expect((plan.follow_ups ?? []).length).toBeGreaterThan(0);
      expect(plan.filters.keywords).toEqual([]);
    });

    it('answers a longer casual message instead of searching the catalog', () => {
      const plan = extractFallbackSearchPlan(
        'I am just saying hello, how has your day been?',
        categories,
      );

      expect(plan.intent).toBe('chat');
      expect(plan.filters.keywords).toEqual([]);
      expect(plan.summary.toLowerCase()).not.toContain('pulling');
    });

    it('keeps men and women clothing on the audience the shopper asked for', () => {
      const mens = extractFallbackSearchPlan(
        "men's shirts under 200 cedis",
        categories,
      );
      const womens = extractFallbackSearchPlan("women's blouse", categories);

      expect(mens.intent).toBe('shop');
      expect(mens.filters.subcategory).toBe("Men's Clothing");
      expect(mens.filters.max_price).toBe(200);
      expect(womens.filters.subcategory).toBe("Women's Clothing");
    });

    it('answers Verndly 3-day escrow questions as chat intent', () => {
      const plan = extractFallbackSearchPlan(
        'How does Paystack escrow work on Verndly?',
        categories,
      );

      expect(plan.intent).toBe('chat');
      expect(plan.summary).toContain('3-day');
      expect(plan.summary).toMatch(/Paystack/i);
    });

    it('extracts max price, condition, sort, subcategory, and keywords deterministically', () => {
      const plan = extractFallbackSearchPlan(
        'cheap brand new sneakers under 250 cedis',
        categories,
      );

      expect(plan.intent).toBe('shop');
      expect(plan.filters).toMatchObject({
        keywords: ['sneakers'],
        subcategory: 'Sneakers',
        max_price: 250,
        condition: 'new',
        sort: 'price_asc',
        in_stock_only: true,
      });
    });

    it('detects new subcategories like Solar & Power Solutions', () => {
      const plan = extractFallbackSearchPlan(
        'solar inverter under 4000',
        categories,
      );

      expect(plan.filters.subcategory).toBe('Solar & Power Solutions');
      expect(plan.filters.max_price).toBe(4000);
    });

    it('extracts between price range and category match', () => {
      const plan = extractFallbackSearchPlan(
        'electronics between 100 and 500',
        categories,
      );

      expect(plan.filters).toMatchObject({
        category: 'Electronics',
        min_price: 100,
        max_price: 500,
      });
    });
  });

  describe('buildBrowseUrl', () => {
    it('encodes all non-null filters into /products query params', () => {
      const url = buildBrowseUrl({
        keywords: ['sneakers', 'shoes'],
        category: 'Fashion',
        subcategory: null,
        brand: null,
        min_price: 100,
        max_price: 300,
        condition: 'new',
        sort: 'price_asc',
        in_stock_only: true,
      });

      expect(url).toBe(
        '/products?search=sneakers&category=Fashion&min_price=100&max_price=300&condition=new&sort=price_asc&in_stock=true',
      );
    });

    it('uses subcategory param when subcategory is identified', () => {
      const url = buildBrowseUrl({
        keywords: ['macbook', 'laptop'],
        category: 'Electronics',
        subcategory: 'Laptops',
        brand: 'Apple',
        min_price: null,
        max_price: 8000,
        condition: null,
        sort: 'newest',
        in_stock_only: true,
      });

      expect(url).toContain('category=Electronics');
      expect(url).toContain('subcategory=Laptops');
      expect(url).toContain('max_price=8000');
    });
  });

  describe('BuyerSearchService.search', () => {
    it('rejects overly short queries', async () => {
      const service = new BuyerSearchService({} as never, {} as never);
      await expect(service.search('a')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it("does not treat a women's listing as a men's result", () => {
      expect(productFitsAudience("Women's floral shirt", 'men')).toBe(false);
      expect(productFitsAudience("Men's oxford shirt", 'men')).toBe(true);
      expect(productFitsAudience('Ladies blouse', 'women')).toBe(true);
    });

    it('keeps a real model reply when the message is not a product search', async () => {
      const findManyProducts = jest.fn();
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: { findMany: findManyProducts },
      };
      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'chat',
          summary:
            'Rainy afternoons in Accra can drag. I can stay with that, or find you a rain jacket if you want one.',
          follow_ups: ['Rain jackets in stock'],
          filters: {
            keywords: [],
            category: null,
            subcategory: null,
            brand: null,
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'newest',
            in_stock_only: true,
          },
        }),
      };
      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search(
        'It has been raining all afternoon, how are you holding up?',
      );

      expect(res.intent).toBe('chat');
      expect(res.summary).toContain('Rainy afternoons');
      expect(res.products).toEqual([]);
      expect(findManyProducts).not.toHaveBeenCalled();
    });

    it('does not search products when the shopper is only talking', async () => {
      const findManyProducts = jest.fn();
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: { findMany: findManyProducts },
      };
      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: "Pulling women's dresses.",
          follow_ups: [],
          filters: {
            keywords: ['dress'],
            category: 'Fashion',
            subcategory: "Women's Dresses",
            brand: null,
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'newest',
            in_stock_only: true,
          },
        }),
      };
      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search(
        "You don't understand me, I was just saying hello",
      );

      expect(res.intent).toBe('chat');
      expect(res.products).toEqual([]);
      expect(findManyProducts).not.toHaveBeenCalled();
    });

    it("drops women's wear when the shopper asked for men", async () => {
      const findManyProducts = jest.fn().mockResolvedValue([
        {
          id: 'women-1',
          title: "Women's floral shirt",
          description: 'Ladies cotton shirt',
          price: 120,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['women'],
          attributes: { subcategory: "Women's Clothing" },
          image_urls: [],
          seller: { store_name: 'Accra', store_link: 'accra' },
        },
        {
          id: 'men-1',
          title: "Men's oxford shirt",
          description: 'Cotton shirt',
          price: 150,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['mens'],
          attributes: { subcategory: "Men's Clothing" },
          image_urls: [],
          seller: { store_name: 'Accra', store_link: 'accra' },
        },
      ]);
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: { findMany: findManyProducts },
      };
      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: "Here are women's shirts.",
          follow_ups: [],
          filters: {
            keywords: ['shirt'],
            category: 'Fashion',
            subcategory: "Women's Clothing",
            brand: null,
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'newest',
            in_stock_only: true,
          },
        }),
      };
      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('shirts for men');

      expect(res.intent).toBe('shop');
      expect(res.filters.subcategory).toBe("Men's Clothing");
      expect(res.products.map((p) => p.id)).toEqual(['men-1']);
      expect(res.summary.toLowerCase()).not.toContain("women's shirts");
    });

    it('short-circuits casual chat without querying products DB', async () => {
      const findManyProducts = jest.fn();
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Electronics' }]),
        },
        product: {
          findMany: findManyProducts,
        },
      };

      const mockGemini = {
        isConfigured: () => false,
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('Hey! How are you?');

      expect(res.intent).toBe('chat');
      expect(res.products).toEqual([]);
      expect(res.total).toBe(0);
      expect(res.follow_ups.length).toBeGreaterThan(0);
      expect(findManyProducts).not.toHaveBeenCalled();
    });

    it('relaxes category filter automatically when strict query returns 0 rows', async () => {
      const findManyProducts = jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: 'prod-1',
            title: 'Matte Black Over-Ear Headphones',
            price: 280,
            currency: 'GHS',
            category: 'Accessories',
            image_urls: ['https://res.cloudinary.com/v/hp.jpg'],
            seller: { store_name: 'Accra Sound', store_link: 'accra-sound' },
          },
        ]);

      const mockPrisma = {
        category: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ name: 'Electronics' }, { name: 'Fashion' }]),
        },
        product: {
          findMany: findManyProducts,
        },
      };

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: 'Looking for headphones under GH₵ 350.',
          follow_ups: ['Wireless only'],
          filters: {
            keywords: ['headphones'],
            category: 'Electronics',
            subcategory: null,
            brand: null,
            min_price: null,
            max_price: 350,
            condition: null,
            sort: 'price_asc',
            in_stock_only: true,
          },
        }),
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('headphones under 350 cedis');

      expect(findManyProducts).toHaveBeenCalledTimes(2);
      expect(res.intent).toBe('shop');
      expect(res.relaxed).toBe(true);
      expect(res.usedAi).toBe(true);
      expect(res.total).toBe(1);
      expect(res.products[0]).toMatchObject({
        id: 'prod-1',
        title: 'Matte Black Over-Ear Headphones',
      });
    });

    it('falls back gracefully when Verndly AI throws an error', async () => {
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'prod-2',
              title: 'Canvas Tote Bag',
              price: 120,
              currency: 'GHS',
              category: 'Fashion',
              image_urls: [],
              seller: { store_name: 'Kente Co', store_link: 'kente-co' },
            },
          ]),
        },
      };

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest
          .fn()
          .mockRejectedValue(new Error('temporary spike')),
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('tote bag under 150');

      expect(res.usedAi).toBe(false);
      expect(res.total).toBe(1);
      expect(res.filters.max_price).toBe(150);
    });

    it('uses live catalog tags and categories to ground Gemini and surface tag-matched products', async () => {
      const mockQueryRaw = jest
        .fn()
        .mockResolvedValueOnce([
          { category: 'Fashion', subcategory: "Men's Clothing", cnt: 14 },
          { category: 'Electronics', subcategory: 'Phones', cnt: 9 },
        ])
        .mockResolvedValueOnce([
          { category: 'Fashion', tag: 'gym', cnt: 6 },
          { category: 'Fashion', tag: 'workout', cnt: 5 },
          { category: 'Fashion', tag: 'activewear', cnt: 4 },
        ])
        .mockResolvedValueOnce([{ brand: 'Nike', cnt: 8 }]);

      const findManyProducts = jest.fn().mockResolvedValue([
        {
          id: 'gym-1',
          title: 'Dry-Fit Breathable Tank Top',
          description: 'Lightweight athletic top',
          price: 110,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['gym', 'workout', 'activewear'],
          attributes: { subcategory: "Men's Clothing" },
          image_urls: [],
          seller: { store_name: 'FitAccra', store_link: 'fitaccra' },
        },
        {
          id: 'unrelated-1',
          title: 'Ceramic Coffee Mug',
          description: 'Matte white mug',
          price: 45,
          currency: 'GHS',
          category: 'Home & Living',
          tags: ['mug', 'kitchen'],
          attributes: {},
          image_urls: [],
          seller: { store_name: 'HomeGH', store_link: 'homegh' },
        },
      ]);

      const mockPrisma = {
        category: {
          findMany: jest
            .fn()
            .mockResolvedValue([
              { name: 'Fashion' },
              { name: 'Electronics' },
              { name: 'Home & Living' },
            ]),
        },
        product: { findMany: findManyProducts },
        $queryRaw: mockQueryRaw,
      };

      const parseBuyerSearchQuery = jest.fn().mockResolvedValue({
        intent: 'shop',
        summary: 'Found activewear suited for gym workouts.',
        follow_ups: ['Gym shorts'],
        filters: {
          keywords: ['workout', 'gym'],
          tags: ['gym', 'workout', 'activewear'],
          category: 'Fashion',
          subcategory: null,
          brand: null,
          min_price: null,
          max_price: null,
          condition: null,
          sort: 'newest',
          in_stock_only: true,
        },
      });

      const service = new BuyerSearchService(
        mockPrisma as never,
        { isConfigured: () => true, parseBuyerSearchQuery } as never,
      );

      const res = await service.search('something for gym workout');

      expect(parseBuyerSearchQuery).toHaveBeenCalledWith(
        'something for gym workout',
        expect.arrayContaining(['Fashion', 'Electronics']),
        [],
        expect.objectContaining({
          popularTags: expect.arrayContaining(['gym', 'workout', 'activewear']),
          popularBrands: ['Nike'],
        }),
      );
      expect(res.products.map((p) => p.id)).toEqual(['gym-1']);
    });

    it('rejects phone cases and chargers when shopper asks for an iPhone, while keeping phone bundles', async () => {
      const findManyProducts = jest.fn().mockResolvedValue([
        {
          id: 'case-1',
          title: 'iPhone 15 Pro Silicone Case',
          description: 'Protective cover for iPhone 15',
          price: 85,
          currency: 'GHS',
          category: 'Electronics',
          tags: ['iphone', 'case', 'cover'],
          attributes: { subcategory: 'Chargers & Accessories' },
          image_urls: [],
          seller: { store_name: 'Accra Tech', store_link: 'accra-tech' },
        },
        {
          id: 'charger-1',
          title: 'Apple 20W Fast Charger for iPhone 15',
          description: 'USB-C adapter',
          price: 150,
          currency: 'GHS',
          category: 'Electronics',
          tags: ['iphone', 'charger'],
          attributes: { subcategory: 'Chargers & Accessories' },
          image_urls: [],
          seller: { store_name: 'Accra Tech', store_link: 'accra-tech' },
        },
        {
          id: 'phone-1',
          title: 'Apple iPhone 15 128GB Unlocked',
          description: 'Brand new factory unlocked',
          price: 9500,
          currency: 'GHS',
          category: 'Electronics',
          brand: 'Apple',
          tags: ['iphone', 'smartphone', 'apple'],
          attributes: { subcategory: 'Phones' },
          image_urls: [],
          seller: { store_name: 'Accra Tech', store_link: 'accra-tech' },
        },
        {
          id: 'phone-2',
          title: 'Apple iPhone 15 256GB with Free Case',
          description: 'Factory unlocked smartphone',
          price: 10800,
          currency: 'GHS',
          category: 'Electronics',
          brand: 'Apple',
          tags: ['iphone', 'smartphone'],
          attributes: { subcategory: 'Phones' },
          image_urls: [],
          seller: { store_name: 'Accra Tech', store_link: 'accra-tech' },
        },
      ]);

      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Electronics' }]),
        },
        product: { findMany: findManyProducts },
      };

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: 'Checking iPhone 15 listings.',
          follow_ups: [],
          filters: {
            keywords: ['iphone 15', 'iphone'],
            tags: ['iphone', 'smartphone'],
            exclude_keywords: ['case', 'charger', 'cable'],
            category: 'Electronics',
            subcategory: 'Phones',
            brand: 'Apple',
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'price_asc',
            in_stock_only: true,
          },
        }),
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('cheap iPhone 15');

      expect(res.products.map((p) => p.id)).toEqual(['phone-1', 'phone-2']);
    });

    it('filters out modifier-only matches before applying price_asc sort', async () => {
      const findManyProducts = jest.fn().mockResolvedValue([
        {
          id: 'cable-1',
          title: 'Black Braided USB-C Cable',
          description: 'Durable black charging cable',
          price: 25,
          currency: 'GHS',
          category: 'Electronics',
          tags: ['black', 'cable'],
          attributes: { subcategory: 'Chargers & Accessories', color: 'Black' },
          image_urls: [],
          seller: { store_name: 'TechGH', store_link: 'techgh' },
        },
        {
          id: 'bag-2',
          title: 'Black Leather Travel Backpack',
          description: 'Spacious laptop backpack',
          price: 320,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['backpack', 'leather', 'black'],
          attributes: {
            subcategory: 'Backpacks & Travel Bags',
            color: 'Black',
          },
          image_urls: [],
          seller: { store_name: 'BagHub', store_link: 'baghub' },
        },
        {
          id: 'bag-1',
          title: 'Classic Black Canvas Backpack',
          description: 'Everyday school backpack',
          price: 165,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['backpack', 'black'],
          attributes: {
            subcategory: 'Backpacks & Travel Bags',
            color: 'Black',
          },
          image_urls: [],
          seller: { store_name: 'BagHub', store_link: 'baghub' },
        },
      ]);

      const mockPrisma = {
        category: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ name: 'Fashion' }, { name: 'Electronics' }]),
        },
        product: { findMany: findManyProducts },
      };

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: 'Finding affordable black backpacks.',
          follow_ups: [],
          filters: {
            keywords: ['backpack', 'black'],
            tags: ['backpack'],
            color: 'black',
            category: 'Fashion',
            subcategory: 'Backpacks & Travel Bags',
            brand: null,
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'price_asc',
            in_stock_only: true,
          },
        }),
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('cheap black backpack');

      expect(res.products.map((p) => p.id)).toEqual(['bag-1', 'bag-2']);
    });

    it('never dumps unrelated category items when a specific product search has 0 matches', async () => {
      const findManyProducts = jest.fn().mockResolvedValue([]);
      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: { findMany: findManyProducts },
      };

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: 'Here are the best red leather boots under GH₵ 300!',
          follow_ups: [],
          filters: {
            keywords: ['boots'],
            tags: ['boots', 'leather'],
            color: 'red',
            category: 'Fashion',
            subcategory: null,
            brand: null,
            min_price: null,
            max_price: 300,
            condition: null,
            sort: 'newest',
            in_stock_only: true,
          },
        }),
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('red leather boots under 300');

      expect(res.products).toEqual([]);
      expect(res.total).toBe(0);
      expect(res.summary.toLowerCase()).toContain("couldn't find");
      expect(res.follow_ups.length).toBeGreaterThan(0);
      // Must NOT do a 4th broad category-only dump query
      expect(findManyProducts).toHaveBeenCalledTimes(2);
    });

    it('applies stage-2 AI reranker to drop subtle mismatches and produce a grounded summary', async () => {
      const findManyProducts = jest.fn().mockResolvedValue([
        {
          id: 'shoe-1',
          title: 'White Nike Air Force 1 Sneakers',
          description: 'Classic low-top sneakers',
          price: 450,
          currency: 'GHS',
          category: 'Fashion',
          brand: 'Nike',
          tags: ['sneakers', 'white', 'nike'],
          attributes: { subcategory: 'Sneakers', color: 'White' },
          image_urls: [],
          seller: { store_name: 'KicksGH', store_link: 'kicksgh' },
        },
        {
          id: 'shoe-2',
          title: 'White Running Trainers',
          description: 'Breathable athletic trainers',
          price: 290,
          currency: 'GHS',
          category: 'Fashion',
          tags: ['sneakers', 'trainers', 'white'],
          attributes: { subcategory: 'Sneakers', color: 'White' },
          image_urls: [],
          seller: { store_name: 'KicksGH', store_link: 'kicksgh' },
        },
      ]);

      const mockPrisma = {
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'Fashion' }]),
        },
        product: { findMany: findManyProducts },
      };

      const rerankBuyerSearchResults = jest.fn().mockResolvedValue({
        selected_ids: ['shoe-1'],
        summary:
          'Found 1 verified pair of white Nike sneakers in stock for GH₵ 450.',
        follow_ups: ['Black Nike sneakers', 'Sneakers under GH₵ 350'],
      });

      const mockGemini = {
        isConfigured: () => true,
        parseBuyerSearchQuery: jest.fn().mockResolvedValue({
          intent: 'shop',
          summary: 'Looking for white Nike sneakers.',
          follow_ups: [],
          filters: {
            keywords: ['sneakers'],
            tags: ['sneakers', 'nike'],
            color: 'white',
            category: 'Fashion',
            subcategory: 'Sneakers',
            brand: 'Nike',
            min_price: null,
            max_price: null,
            condition: null,
            sort: 'newest',
            in_stock_only: true,
          },
        }),
        rerankBuyerSearchResults,
      };

      const service = new BuyerSearchService(
        mockPrisma as never,
        mockGemini as never,
      );

      const res = await service.search('white Nike sneakers');

      expect(rerankBuyerSearchResults).toHaveBeenCalledTimes(1);
      expect(res.products.map((p) => p.id)).toEqual(['shoe-1']);
      expect(res.summary).toContain('GH₵ 450');
      expect(res.follow_ups).toEqual([
        'Black Nike sneakers',
        'Sneakers under GH₵ 350',
      ]);
    });
  });
});
