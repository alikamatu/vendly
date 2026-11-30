import { Prisma } from '@prisma/client';

/** Order statuses that mean the buyer has paid or the seller is still fulfilling. */
export const PAID_OR_PROCESSING_ORDER_STATUSES = [
  'PAID',
  'PROCESSING',
  'PROCESSED',
] as const;

/**
 * Order lines that must keep their product: the order is paid, still being
 * processed, or the payment succeeded and escrow has not been released.
 */
export function liveOrderItemFilter(
  productIds: string | string[],
): Prisma.OrderItemWhereInput {
  const product_id = Array.isArray(productIds)
    ? { in: productIds }
    : productIds;

  return {
    product_id,
    OR: [
      {
        order: {
          status: { in: [...PAID_OR_PROCESSING_ORDER_STATUSES] },
        },
      },
      {
        order: {
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
          transaction: {
            is: {
              status: 'SUCCESS',
              payout: { is: null },
            },
          },
        },
      },
    ],
  };
}
