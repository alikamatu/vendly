import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { syncProductQuantity } from '../category/catalog-apply';

export const STOCK_HOLD_TTL_MS = 15 * 60 * 1000;

export interface ReserveItemInput {
  orderId: string;
  productId: string;
  variantId?: string | null;
  quantity: number;
  title: string;
}

@Injectable()
export class StockHoldsService {
  private readonly logger = new Logger(StockHoldsService.name);
  private sweeping = false;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Sweeps orphaned HELD stock reservations whose expires_at has passed.
   * Restores inventory atomically and cancels unpaid AWAITING_PAYMENT orders.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async sweepOrphanedHolds(): Promise<{
    released: number;
    ordersAffected: number;
  }> {
    if (this.sweeping) {
      return { released: 0, ordersAffected: 0 };
    }
    this.sweeping = true;
    try {
      const now = new Date();
      const expiredHolds = await this.prisma.stockHold.findMany({
        where: {
          status: 'HELD',
          expires_at: { lte: now },
        },
        include: {
          order: { select: { id: true, status: true } },
        },
        take: 200,
      });

      if (expiredHolds.length === 0) {
        return { released: 0, ordersAffected: 0 };
      }

      const releasableOrderIds = Array.from(
        new Set(
          expiredHolds
            .filter(
              (h) =>
                h.order &&
                !['PAID', 'COMPLETED', 'DELIVERED'].includes(
                  h.order.status.toUpperCase(),
                ),
            )
            .map((h) => h.order_id),
        ),
      );

      if (releasableOrderIds.length === 0) {
        return { released: 0, ordersAffected: 0 };
      }

      const released = await this.releaseForOrders(
        releasableOrderIds,
        'orphan_hold_sweep',
      );

      await this.prisma.order.updateMany({
        where: {
          id: { in: releasableOrderIds },
          status: 'AWAITING_PAYMENT',
        },
        data: { status: 'CANCELLED' },
      });

      this.logger.log(
        `Swept ${released} orphaned stock hold(s) across ${releasableOrderIds.length} order(s)`,
      );
      return { released, ordersAffected: releasableOrderIds.length };
    } finally {
      this.sweeping = false;
    }
  }

  /**
   * Atomically decrements inventory and creates HELD StockHold rows inside an
   * active Prisma transaction. Concurrent buyers racing for the last item are
   * serialized by the row-level `UPDATE ... WHERE quantity_available >= qty`
   * predicate so exactly one winner succeeds.
   */
  async reserveInTransaction(
    tx: Prisma.TransactionClient,
    items: ReserveItemInput[],
    expiresAt: Date,
  ): Promise<void> {
    const variantProductIds = new Set<string>();

    for (const item of items) {
      if (item.variantId) {
        const updated = await tx.productVariant.updateMany({
          where: {
            id: item.variantId,
            quantity_available: { gte: item.quantity },
          },
          data: { quantity_available: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new ConflictException({
            code: 'OUT_OF_STOCK',
            message: `"${item.title}" is out of stock or does not have enough units available.`,
            productId: item.productId,
            variantId: item.variantId,
          });
        }
        variantProductIds.add(item.productId);
      } else {
        const updated = await tx.product.updateMany({
          where: {
            id: item.productId,
            quantity_available: { gte: item.quantity },
          },
          data: { quantity_available: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new ConflictException({
            code: 'OUT_OF_STOCK',
            message: `"${item.title}" is out of stock or does not have enough units available.`,
            productId: item.productId,
          });
        }
      }

      await tx.stockHold.create({
        data: {
          order_id: item.orderId,
          product_id: item.productId,
          variant_id: item.variantId ?? null,
          quantity: item.quantity,
          status: 'HELD',
          expires_at: expiresAt,
        },
      });
    }

    for (const productId of variantProductIds) {
      await syncProductQuantity(tx, productId);
    }
  }

  /**
   * Releases HELD stock holds for the given order IDs and restores inventory.
   * Idempotent: only rows currently in HELD state are updated & restored.
   */
  async releaseForOrders(orderIds: string[], reason: string): Promise<number> {
    if (orderIds.length === 0) return 0;

    return this.prisma.$transaction(async (tx) => {
      const holds = await tx.stockHold.findMany({
        where: { order_id: { in: orderIds }, status: 'HELD' },
      });
      if (holds.length === 0) return 0;

      let released = 0;
      const variantProductIds = new Set<string>();

      for (const hold of holds) {
        // Guard against concurrent release races by conditioning on status='HELD'.
        const claimed = await tx.stockHold.updateMany({
          where: { id: hold.id, status: 'HELD' },
          data: { status: 'RELEASED' },
        });
        if (claimed.count === 0) continue;

        if (hold.variant_id) {
          await tx.productVariant.updateMany({
            where: { id: hold.variant_id },
            data: { quantity_available: { increment: hold.quantity } },
          });
          variantProductIds.add(hold.product_id);
        } else {
          await tx.product.updateMany({
            where: { id: hold.product_id },
            data: { quantity_available: { increment: hold.quantity } },
          });
        }
        released++;
      }

      for (const productId of variantProductIds) {
        await syncProductQuantity(tx, productId);
      }

      if (released > 0) {
        this.logger.log(
          `Released ${released} stock hold(s) for orders=[${orderIds.join(',')}] reason=${reason}`,
        );
      }
      return released;
    });
  }

  /**
   * Converts HELD stock holds to CONVERTED when payment succeeds.
   * Returns true if at least one hold was converted (meaning stock was already
   * reserved and must NOT be deducted a second time by finalizeOrderInventory).
   */
  async convertForOrder(orderId: string): Promise<boolean> {
    const res = await this.prisma.stockHold.updateMany({
      where: { order_id: orderId, status: 'HELD' },
      data: { status: 'CONVERTED' },
    });
    return res.count > 0;
  }

  /**
   * Checks whether an order already had its holds released/expired and attempts
   * to re-acquire stock atomically (used for late-approval checks in T3.4).
   * Returns true if stock was successfully acquired, false if stock is gone.
   */
  async tryReacquireForLatePayment(orderId: string): Promise<boolean> {
    return this.prisma
      .$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: { items: true, stock_holds: true },
        });
        if (!order) return false;

        // If holds are still HELD, convert them directly — stock is still ours!
        const heldCount = order.stock_holds.filter(
          (h) => h.status === 'HELD',
        ).length;
        if (heldCount > 0) {
          await tx.stockHold.updateMany({
            where: { order_id: orderId, status: 'HELD' },
            data: { status: 'CONVERTED' },
          });
          return true;
        }

        // Already converted (idempotent replay)
        const convertedCount = order.stock_holds.filter(
          (h) => h.status === 'CONVERTED',
        ).length;
        if (convertedCount > 0) return true;

        // Stock holds were previously released — try to re-decrement atomically
        const variantProductIds = new Set<string>();
        for (const item of order.items) {
          if (item.variant_id) {
            const upd = await tx.productVariant.updateMany({
              where: {
                id: item.variant_id,
                quantity_available: { gte: item.quantity },
              },
              data: { quantity_available: { decrement: item.quantity } },
            });
            if (upd.count === 0) {
              throw new Error('LATE_PAYMENT_OUT_OF_STOCK');
            }
            if (item.product_id) variantProductIds.add(item.product_id);
          } else if (item.product_id) {
            const upd = await tx.product.updateMany({
              where: {
                id: item.product_id,
                quantity_available: { gte: item.quantity },
              },
              data: { quantity_available: { decrement: item.quantity } },
            });
            if (upd.count === 0) {
              throw new Error('LATE_PAYMENT_OUT_OF_STOCK');
            }
          }
        }

        for (const productId of variantProductIds) {
          await syncProductQuantity(tx, productId);
        }

        for (const item of order.items) {
          if (!item.product_id) continue;
          await tx.stockHold.create({
            data: {
              order_id: orderId,
              product_id: item.product_id,
              variant_id: item.variant_id ?? null,
              quantity: item.quantity,
              status: 'CONVERTED',
              expires_at: new Date(),
            },
          });
        }

        return true;
      })
      .catch((err: unknown) => {
        if ((err as Error)?.message === 'LATE_PAYMENT_OUT_OF_STOCK') {
          return false;
        }
        throw err;
      });
  }
}
