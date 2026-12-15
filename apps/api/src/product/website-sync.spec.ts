import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  WebsiteImportService,
  mapShopifyProductToPreview,
  mapWooProductToPreview,
  normalizeComparableUrl,
  resolveSyncedQuantity,
} from './website-import.service';

describe('Website Product Sync', () => {
  describe('resolveSyncedQuantity', () => {
    it('sets exact stock count when remote reports exact inventory', () => {
      expect(resolveSyncedQuantity(5, { quantity: 14, isExact: true })).toEqual(
        {
          nextQuantity: 14,
          changed: true,
          markedOutOfStock: false,
          restocked: false,
        },
      );

      expect(resolveSyncedQuantity(5, { quantity: 0, isExact: true })).toEqual({
        nextQuantity: 0,
        changed: true,
        markedOutOfStock: true,
        restocked: false,
      });

      expect(resolveSyncedQuantity(0, { quantity: 8, isExact: true })).toEqual({
        nextQuantity: 8,
        changed: true,
        markedOutOfStock: false,
        restocked: true,
      });
    });

    it('preserves seller manual Verndly stock when remote only gives boolean InStock', () => {
      expect(resolveSyncedQuantity(7, { quantity: 1, isExact: false })).toEqual(
        {
          nextQuantity: 7,
          changed: false,
          markedOutOfStock: false,
          restocked: false,
        },
      );
    });

    it('marks out of stock when boolean availability is false', () => {
      expect(resolveSyncedQuantity(7, { quantity: 0, isExact: false })).toEqual(
        {
          nextQuantity: 0,
          changed: true,
          markedOutOfStock: true,
          restocked: false,
        },
      );
    });

    it('restores stock to 1 when item was 0 and remote becomes InStock', () => {
      expect(resolveSyncedQuantity(0, { quantity: 1, isExact: false })).toEqual(
        {
          nextQuantity: 1,
          changed: true,
          markedOutOfStock: false,
          restocked: true,
        },
      );
    });
  });

  describe('Platform stock_is_exact & source metadata extraction', () => {
    it('extracts exact WooCommerce stock_quantity and add_to_cart.maximum', () => {
      const exact = mapWooProductToPreview(
        {
          id: 42,
          name: 'Kente Tote Bag',
          prices: {
            price: '12000',
            currency_minor_unit: 2,
            currency_code: 'GHS',
          },
          is_in_stock: true,
          add_to_cart: { maximum: 9 },
          permalink: 'https://shop.example.com/product/kente-tote',
          images: [{ src: 'https://shop.example.com/img.jpg' }],
        },
        ['Fashion'],
      );
      expect(exact?.quantity_available).toBe(9);
      expect(exact?.stock_is_exact).toBe(true);
      expect(exact?.source_platform).toBe('woocommerce');
      expect(exact?.source_external_id).toBe('42');

      const unlimited = mapWooProductToPreview(
        {
          id: 43,
          name: 'Beaded Bracelet',
          prices: {
            price: '5000',
            currency_minor_unit: 2,
            currency_code: 'GHS',
          },
          is_in_stock: true,
          add_to_cart: { maximum: 9999 },
          permalink: 'https://shop.example.com/product/bracelet',
          images: [],
        },
        ['Fashion'],
      );
      expect(unlimited?.quantity_available).toBe(1);
      expect(unlimited?.stock_is_exact).toBe(false);
    });

    it('extracts Shopify boolean availability and exact inventory_quantity when present', () => {
      const boolOnly = mapShopifyProductToPreview(
        {
          id: 901,
          handle: 'shea-butter',
          title: 'Raw Shea Butter',
          variants: [{ price: '45.00', available: false }],
          images: [],
        },
        'https://beauty.example.com',
        ['Beauty'],
      );
      expect(boolOnly?.quantity_available).toBe(0);
      expect(boolOnly?.stock_is_exact).toBe(false);
      expect(boolOnly?.source_platform).toBe('shopify');
      expect(boolOnly?.source_external_id).toBe('901');

      const withQty = mapShopifyProductToPreview(
        {
          id: 902,
          handle: 'black-soap',
          title: 'African Black Soap',
          variants: [
            { price: '30.00', available: true, inventory_quantity: 4 },
            { price: '30.00', available: true, inventory_quantity: 6 },
          ],
          images: [],
        },
        'https://beauty.example.com',
        ['Beauty'],
      );
      expect(withQty?.quantity_available).toBe(10);
      expect(withQty?.stock_is_exact).toBe(true);
    });

    it('normalizes comparable URLs ignoring www and trailing slash', () => {
      expect(
        normalizeComparableUrl('https://www.MyShop.com/products/shirt/'),
      ).toBe('myshop.com/products/shirt');
    });
  });

  describe('WebsiteImportService syncProduct & syncAllProducts', () => {
    const makeService = (prismaOverrides: Record<string, any> = {}) => {
      const prisma: any = {
        sellerProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'seller-1',
            source_website_url: 'https://shop.example.com',
            last_website_sync_at: null,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        product: {
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn().mockResolvedValue({}),
          count: jest.fn().mockResolvedValue(2),
        },
        category: {
          findMany: jest.fn().mockResolvedValue([{ name: 'General' }]),
        },
        ...prismaOverrides,
      };
      const gemini: any = {};
      const whatsapp: any = { commitImport: jest.fn() };
      return {
        service: new WebsiteImportService(prisma, gemini, whatsapp),
        prisma,
      };
    };

    it('updates stock and price while keeping title/description untouched when syncDetails is false', async () => {
      const { service, prisma } = makeService();
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        seller_id: 'seller-1',
        title: 'Custom Verndly Title',
        description: 'My custom Verndly description.',
        price: new Prisma.Decimal('100.00'),
        original_price: null,
        quantity_available: 6,
        status: 'active',
        source_url: 'https://shop.example.com/products/sneaker',
        source_platform: 'shopify',
        source_external_id: '101',
      });

      jest.spyOn(service, 'previewWebsite').mockResolvedValue({
        source: 'shopify',
        siteUrl: 'https://shop.example.com/products/sneaker',
        warnings: [],
        items: [
          {
            tempId: 't1',
            externalId: '101',
            source_external_id: '101',
            source_platform: 'shopify',
            source_url: 'https://shop.example.com/products/sneaker',
            title: 'Remote Website Title',
            description: 'Remote website description',
            price: 125,
            original_price: 150,
            currency: 'GHS',
            category: 'Fashion',
            condition: 'new',
            quantity_available: 0,
            stock_is_exact: false,
            brand: '',
            tags: [],
            image_urls: [],
            status: 'active',
          },
        ],
      });

      const res = await service.syncProduct('user-1', 'prod-1', {
        syncDetails: false,
      });

      expect(res.ok).toBe(true);
      expect(res.changed).toBe(true);
      expect(res.changes?.price).toEqual({ from: 100, to: 125 });
      expect(res.changes?.quantity).toEqual({ from: 6, to: 0 });
      expect(res.changes?.markedOutOfStock).toBe(true);
      expect(res.changes?.title).toBeUndefined();

      const updateCall = prisma.product.update.mock.calls[0][0];
      expect(updateCall.data.quantity_available).toBe(0);
      expect(updateCall.data.title).toBeUndefined();
      expect(updateCall.data.description).toBeUndefined();
      expect(updateCall.data.last_sync_status).toBe('SYNCED');
    });

    it('blocks non-owner from syncing another seller product', async () => {
      const { service, prisma } = makeService();
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-2',
        seller_id: 'other-seller',
        title: 'Other Product',
        description: null,
        price: new Prisma.Decimal('50.00'),
        original_price: null,
        quantity_available: 2,
        status: 'active',
        source_url: 'https://shop.example.com/products/item',
        source_platform: 'html',
        source_external_id: null,
      });

      await expect(service.syncProduct('user-1', 'prod-2')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects private/SSRF source URLs on syncProduct', async () => {
      const { service, prisma } = makeService();
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-3',
        seller_id: 'seller-1',
        title: 'Internal',
        description: null,
        price: new Prisma.Decimal('50.00'),
        original_price: null,
        quantity_available: 2,
        status: 'active',
        source_url: null,
        source_platform: null,
        source_external_id: null,
      });

      await expect(
        service.syncProduct('user-1', 'prod-3', {
          sourceUrl: 'http://127.0.0.1:8080/admin',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('syncs catalog batch, detects new website products, and enforces cooldown', async () => {
      const { service, prisma } = makeService();
      const linked = [
        {
          id: 'p-1',
          title: 'Classic Tee',
          description: 'Soft cotton',
          price: new Prisma.Decimal('80.00'),
          original_price: null,
          quantity_available: 5,
          source_url: 'https://shop.example.com/products/classic-tee',
          source_platform: 'woocommerce',
          source_external_id: '501',
        },
        {
          id: 'p-2',
          title: 'Denim Cap',
          description: 'Blue cap',
          price: new Prisma.Decimal('60.00'),
          original_price: null,
          quantity_available: 0,
          source_url: 'https://shop.example.com/products/denim-cap',
          source_platform: 'woocommerce',
          source_external_id: '502',
        },
      ];

      prisma.product.findMany
        .mockResolvedValueOnce(linked)
        .mockResolvedValueOnce(
          linked.map((l) => ({
            title: l.title,
            source_url: l.source_url,
            source_external_id: l.source_external_id,
          })),
        );

      jest.spyOn(service, 'previewWebsite').mockResolvedValue({
        source: 'woocommerce',
        siteUrl: 'https://shop.example.com',
        warnings: [],
        items: [
          {
            tempId: 'wc-1',
            externalId: '501',
            source_external_id: '501',
            source_platform: 'woocommerce',
            source_url: 'https://shop.example.com/products/classic-tee',
            title: 'Classic Tee',
            description: 'Soft cotton',
            price: 95,
            original_price: null,
            currency: 'GHS',
            category: 'Fashion',
            condition: 'new',
            quantity_available: 12,
            stock_is_exact: true,
            brand: '',
            tags: [],
            image_urls: [],
            status: 'active',
          },
          {
            tempId: 'wc-2',
            externalId: '502',
            source_external_id: '502',
            source_platform: 'woocommerce',
            source_url: 'https://shop.example.com/products/denim-cap',
            title: 'Denim Cap',
            description: 'Blue cap',
            price: 60,
            original_price: null,
            currency: 'GHS',
            category: 'Fashion',
            condition: 'new',
            quantity_available: 1,
            stock_is_exact: false,
            brand: '',
            tags: [],
            image_urls: [],
            status: 'active',
          },
          {
            tempId: 'wc-3',
            externalId: '503',
            source_external_id: '503',
            source_platform: 'woocommerce',
            source_url: 'https://shop.example.com/products/new-hoodie',
            title: 'Brand New Hoodie',
            description: 'Heavyweight fleece',
            price: 220,
            original_price: null,
            currency: 'GHS',
            category: 'Fashion',
            condition: 'new',
            quantity_available: 4,
            stock_is_exact: true,
            brand: '',
            tags: [],
            image_urls: [],
            status: 'active',
          },
        ],
      });

      const summary = await service.syncAllProducts('user-1');

      expect(summary.synced).toBe(2);
      expect(summary.updated).toBe(2);
      expect(summary.pricesUpdated).toBe(1);
      expect(summary.restocked).toBe(1);
      expect(summary.markedOutOfStock).toBe(0);
      expect(summary.failed).toBe(0);
      expect(summary.newProductsCount).toBe(1);
      expect(summary.newProductSamples).toEqual(['Brand New Hoodie']);

      // Immediate second call hits cooldown
      await expect(service.syncAllProducts('user-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
