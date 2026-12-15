import { Prisma } from '@prisma/client';

/**
 * Buyer-side Escrow Protection fee percentage (2%) charged when a buyer keeps
 * Escrow Protection enabled on an online Paystack / Mobile Money checkout.
 */
export const ESCROW_FEE_PERCENT = 2;

export function computeEscrowFee(
  baseAmount: Prisma.Decimal | number | string,
  escrowEnabled: boolean,
): Prisma.Decimal {
  if (!escrowEnabled) {
    return new Prisma.Decimal('0.00');
  }
  const base = new Prisma.Decimal(baseAmount);
  if (base.lte(0)) {
    return new Prisma.Decimal('0.00');
  }
  const fee = base.mul(ESCROW_FEE_PERCENT).div(100);
  return new Prisma.Decimal(fee.toFixed(2));
}

/**
 * Computes the seller's gross order revenue from a verified transaction amount
 * by excluding the platform-retained buyer escrow protection fee.
 */
export function computeSellerGrossFromTx(
  txAmount: Prisma.Decimal | number | string,
  escrowFee?: Prisma.Decimal | number | string | null,
): Prisma.Decimal {
  const gross = new Prisma.Decimal(txAmount);
  const fee =
    escrowFee != null ? new Prisma.Decimal(escrowFee) : new Prisma.Decimal(0);
  if (fee.lte(0)) return gross;
  const adjusted = gross.sub(fee);
  return adjusted.gt(0) ? adjusted : new Prisma.Decimal(0);
}
