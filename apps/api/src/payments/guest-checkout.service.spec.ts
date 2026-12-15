import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Cache } from 'cache-manager';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { PaystackChargeService } from './paystack-charge.service';
import { StockHoldsService } from './stock-holds.service';
import { GuestCheckoutService } from './guest-checkout.service';
import { GuestCheckoutDto } from './dto/guest-checkout.dto';
import { getSafePaymentError } from './paystack-error-mapper';

describe('GuestCheckoutService (T2.3)', () => {
  const sellerA = {
    id: 'seller-a',
    store_name: 'Accra Kicks',
    is_seller_verified: true,
    is_shop_open: true,
    shop_reopens_at: null,
    shop_closed_message: null,
    fulfillment_mode: 'BOTH',
    delivery_free: true,
    delivery_bands: [],
    latitude: null,
    longitude: null,
    user: {
      is_suspended: false,
      disabled_at: null,
      deletion_scheduled_for: null,
    },
  };

  const sellerB = {
    ...sellerA,
    id: 'seller-b',
    store_name: 'Kumasi Audio',
  };

  const productA = {
    id: 'prod-a',
    title: 'Air Runner',
    price: new Prisma.Decimal('150.00'),
    status: 'published',
    quantity_available: 3,
    seller_id: 'seller-a',
    seller: sellerA,
  };

  const productB = {
    id: 'prod-b',
    title: 'Studio Buds',
    price: new Prisma.Decimal('80.00'),
    status: 'published',
    quantity_available: 2,
    seller_id: 'seller-b',
    seller: sellerB,
  };

  const baseDto: GuestCheckoutDto = {
    items: [{ productId: 'prod-a', quantity: 1 }],
    contactPhone: '0241234567',
    walletPhone: '0241234567',
    network: 'mtn',
    name: 'Kwame Mensah',
    deliveryMethod: 'PICKUP',
    deliveryLocation: 'Store Pickup',
  };

  let cacheStore: Map<string, unknown>;
  let cacheMock: { get: jest.Mock; set: jest.Mock };
  let chargeMock: { chargeMobileMoney: jest.Mock };
  let txMock: {
    payment: { create: jest.Mock };
    order: { create: jest.Mock };
    transaction: { create: jest.Mock };
    product: { updateMany: jest.Mock };
    productVariant: { updateMany: jest.Mock };
    stockHold: { create: jest.Mock };
  };
  let prismaMock: {
    payment: { findUnique: jest.Mock; update: jest.Mock };
    product: { findMany: jest.Mock };
    productVariant: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let stockHolds: StockHoldsService;
  let service: GuestCheckoutService;
  let orderCounter: number;

  beforeEach(() => {
    orderCounter = 0;
    cacheStore = new Map();
    cacheMock = {
      get: jest.fn(async (k: string) => cacheStore.get(k)),
      set: jest.fn(async (k: string, v: unknown) => {
        cacheStore.set(k, v);
      }),
    };
    chargeMock = {
      chargeMobileMoney: jest.fn().mockResolvedValue({
        ok: true,
        nextState: 'awaiting_approval',
        providerStatus: 'pay_offline',
        providerRef: 'ps_ref_1',
        displayText: 'Approve prompt on your MTN phone',
      }),
    };
    txMock = {
      payment: {
        create: jest.fn().mockResolvedValue({ id: 'pay-uuid-1' }),
      },
      order: {
        create: jest.fn(async () => ({ id: `ord-uuid-${++orderCounter}` })),
      },
      transaction: {
        create: jest.fn().mockResolvedValue({ id: 'txn-1' }),
      },
      product: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productVariant: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stockHold: {
        create: jest.fn().mockResolvedValue({ id: 'hold-1' }),
      },
    };
    prismaMock = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([productA]),
      },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(txMock),
      ),
    };

    stockHolds = new StockHoldsService(prismaMock as unknown as PrismaService);
    service = new GuestCheckoutService(
      prismaMock as unknown as PrismaService,
      new PaymentStateMachineService(),
      chargeMock as unknown as PaystackChargeService,
      stockHolds,
      cacheMock as unknown as Cache,
    );
  });

  it('rejects missing Idempotency-Key header before touching DB or Paystack', async () => {
    await expect(service.checkout(baseDto, '')).rejects.toMatchObject({
      response: { code: 'IDEMPOTENCY_KEY_REQUIRED' },
    });
    expect(chargeMock.chargeMobileMoney).not.toHaveBeenCalled();
  });

  it('proves double-submit with same Idempotency-Key creates only a single Paystack charge', async () => {
    const first = await service.checkout(baseDto, 'idem-key-12345678');
    const second = await service.checkout(baseDto, 'idem-key-12345678');

    expect(chargeMock.chargeMobileMoney).toHaveBeenCalledTimes(1);
    expect(first.paymentId).toBe('pay-uuid-1');
    expect(first.idempotentReplay).toBe(false);
    expect(second.paymentId).toBe(first.paymentId);
    expect(second.orders[0].orderId).toBe(first.orders[0].orderId);
    expect(second.idempotentReplay).toBe(true);
  });

  it('rejects client price tampering with PRICE_MISMATCH before any charge', async () => {
    await expect(
      service.checkout(
        {
          ...baseDto,
          items: [{ productId: 'prod-a', quantity: 1, expectedUnitPrice: 1.0 }],
        },
        'idem-tamper-1234',
      ),
    ).rejects.toMatchObject({
      response: { code: 'PRICE_MISMATCH' },
    });

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(chargeMock.chargeMobileMoney).not.toHaveBeenCalled();
  });

  it('returns OUT_OF_STOCK before any Paystack charge when inventory cannot be reserved', async () => {
    txMock.product.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.checkout(baseDto, 'idem-oos-12345678'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(chargeMock.chargeMobileMoney).not.toHaveBeenCalled();
  });

  it('supports multi-seller carts with one payment and internal per-seller sub-orders', async () => {
    prismaMock.product.findMany.mockResolvedValueOnce([productA, productB]);

    const res = await service.checkout(
      {
        ...baseDto,
        items: [
          { productId: 'prod-a', quantity: 1 },
          { productId: 'prod-b', quantity: 2 },
        ],
      },
      'idem-multi-12345678',
    );

    expect(res.amount).toBe(316.2); // (150 + 2*80) + 2% escrow fee
    expect(res.orders).toHaveLength(2);
    expect(txMock.order.create).toHaveBeenCalledTimes(2);
    expect(txMock.transaction.create).toHaveBeenCalledTimes(2);
    expect(chargeMock.chargeMobileMoney).toHaveBeenCalledTimes(1);
    expect(chargeMock.chargeMobileMoney).toHaveBeenCalledWith(
      expect.objectContaining({ amountGhs: 316.2 }),
    );
  });

  it('waives the 2% escrow fee when buyer opts out (escrowEnabled: false)', async () => {
    prismaMock.product.findMany.mockResolvedValueOnce([productA]);

    const res = await service.checkout(
      {
        ...baseDto,
        items: [{ productId: 'prod-a', quantity: 1 }],
        escrowEnabled: false,
      },
      'idem-direct-no-escrow-1',
    );

    expect(res.amount).toBe(150);
    expect(txMock.order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          escrow_enabled: false,
          escrow_fee: new Prisma.Decimal('0.00'),
          total_amount: new Prisma.Decimal(150),
        }),
      }),
    );
    expect(chargeMock.chargeMobileMoney).toHaveBeenCalledWith(
      expect.objectContaining({ amountGhs: 150 }),
    );
  });

  it('releases stock holds if immediate Paystack charge is declined', async () => {
    const releaseSpy = jest
      .spyOn(stockHolds, 'releaseForOrders')
      .mockResolvedValue(1);
    chargeMock.chargeMobileMoney.mockResolvedValueOnce({
      ok: false,
      nextState: 'failed',
      retryable: true,
      providerRef: null,
      error: getSafePaymentError('INSUFFICIENT_BALANCE'),
    });

    await expect(
      service.checkout(baseDto, 'idem-decline-1234'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(releaseSpy).toHaveBeenCalledWith(
      ['ord-uuid-1'],
      'charge_failed:INSUFFICIENT_BALANCE',
    );
  });
});
