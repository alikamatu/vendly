import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StockHoldsService } from './stock-holds.service';

describe('StockHoldsService (T3.3)', () => {
  it('concurrent checkouts for the last item produce strictly one winner and one OUT_OF_STOCK loser', async () => {
    // Atomic in-memory inventory mimicking PostgreSQL `UPDATE ... WHERE quantity_available >= qty`
    let availableStock = 1;
    const holds: Array<{
      id: string;
      order_id: string;
      quantity: number;
      status: string;
    }> = [];

    const txMock = {
      product: {
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string; quantity_available: { gte: number } };
            data: { quantity_available: { decrement: number } };
          }) => {
            if (availableStock >= where.quantity_available.gte) {
              availableStock -= data.quantity_available.decrement;
              return { count: 1 };
            }
            return { count: 0 };
          },
        ),
      },
      productVariant: { updateMany: jest.fn() },
      stockHold: {
        create: jest.fn(
          async ({
            data,
          }: {
            data: { order_id: string; quantity: number; status: string };
          }) => {
            const row = { id: `hold-${holds.length + 1}`, ...data };
            holds.push(row);
            return row;
          },
        ),
      },
    };

    const service = new StockHoldsService({} as unknown as PrismaService);
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    const results = await Promise.allSettled([
      service.reserveInTransaction(
        txMock as unknown as Prisma.TransactionClient,
        [
          {
            orderId: 'order-1',
            productId: 'prod-1',
            quantity: 1,
            title: 'Last Sneaker',
          },
        ],
        expiresAt,
      ),
      service.reserveInTransaction(
        txMock as unknown as Prisma.TransactionClient,
        [
          {
            orderId: 'order-2',
            productId: 'prod-1',
            quantity: 1,
            title: 'Last Sneaker',
          },
        ],
        expiresAt,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    expect(availableStock).toBe(0);
    expect(holds).toHaveLength(1);
  });

  it('releaseForOrders restores stock idempotently without double-incrementing', async () => {
    let availableStock = 0;
    let holdStatus: 'HELD' | 'RELEASED' = 'HELD';

    const txMock = {
      stockHold: {
        findMany: jest.fn(async () =>
          holdStatus === 'HELD'
            ? [
                {
                  id: 'hold-1',
                  order_id: 'ord-1',
                  product_id: 'prod-1',
                  variant_id: null,
                  quantity: 2,
                  status: holdStatus,
                },
              ]
            : [],
        ),
        updateMany: jest.fn(async () => {
          if (holdStatus !== 'HELD') return { count: 0 };
          holdStatus = 'RELEASED';
          return { count: 1 };
        }),
      },
      product: {
        updateMany: jest.fn(
          async ({
            data,
          }: {
            data: { quantity_available: { increment: number } };
          }) => {
            availableStock += data.quantity_available.increment;
            return { count: 1 };
          },
        ),
      },
      productVariant: { updateMany: jest.fn() },
    };

    const prismaMock = {
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(txMock),
      ),
    };

    const service = new StockHoldsService(
      prismaMock as unknown as PrismaService,
    );

    const first = await service.releaseForOrders(['ord-1'], 'payment_expired');
    const second = await service.releaseForOrders(['ord-1'], 'payment_expired');

    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(availableStock).toBe(2);
  });

  it('sweepOrphanedHolds releases expired unpaid holds and skips PAID orders', async () => {
    const prismaMock = {
      stockHold: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'hold-expired',
            order_id: 'ord-unpaid',
            status: 'HELD',
            order: { id: 'ord-unpaid', status: 'AWAITING_PAYMENT' },
          },
          {
            id: 'hold-paid',
            order_id: 'ord-paid',
            status: 'HELD',
            order: { id: 'ord-paid', status: 'PAID' },
          },
        ]),
      },
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const service = new StockHoldsService(
      prismaMock as unknown as PrismaService,
    );
    const releaseSpy = jest
      .spyOn(service, 'releaseForOrders')
      .mockResolvedValue(1);

    const res = await service.sweepOrphanedHolds();

    expect(releaseSpy).toHaveBeenCalledWith(
      ['ord-unpaid'],
      'orphan_hold_sweep',
    );
    expect(prismaMock.order.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-unpaid'] }, status: 'AWAITING_PAYMENT' },
      data: { status: 'CANCELLED' },
    });
    expect(res).toEqual({ released: 1, ordersAffected: 1 });
  });
});
