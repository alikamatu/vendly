import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export const CUSTODY_PLATFORM_ESCROW = 'PLATFORM_ESCROW' as const;
export const CUSTODY_SELLER_DIRECT = 'SELLER_DIRECT' as const;
export const CASH_COLLECTED_STATUS = 'CASH_COLLECTED' as const;

export const CASH_PROVIDERS = new Set(['CASH', 'CASH_ON_DELIVERY']);
export const ONLINE_CUSTODY_PROVIDERS = new Set(['PAYSTACK']);

export interface CustodyTransactionLike {
  id?: string;
  order_id?: string | null;
  reference?: string | null;
  amount?: Prisma.Decimal | number | string | null;
  status?: string | null;
  provider?: string | null;
  provider_ref?: string | null;
  custody?: string | null;
  verified_at?: Date | string | null;
  verified_amount?: Prisma.Decimal | number | string | null;
  verified_currency?: string | null;
}

export interface ExpectedOrderLike {
  id: string;
  total_amount?: Prisma.Decimal | number | string | null;
}

export function toPesewas(
  amount: Prisma.Decimal | number | string | null | undefined,
): number {
  if (amount == null) return Number.NaN;
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return Number.NaN;
  return Math.round(numeric * 100);
}

export function isSyntheticProviderRef(
  providerRef: string | null | undefined,
): boolean {
  const clean = String(providerRef ?? '').trim();
  if (!clean) return true;
  return /^(CASH_|LOCAL_|PENDING_|MANUAL_|OFFLINE_)/i.test(clean);
}

export function isCashProvider(provider: string | null | undefined): boolean {
  return CASH_PROVIDERS.has(
    String(provider ?? '')
      .trim()
      .toUpperCase(),
  );
}

export function isCashTransactionLike(
  tx: CustodyTransactionLike | null | undefined,
): boolean {
  if (!tx) return false;
  if (isCashProvider(tx.provider)) return true;
  if (
    String(tx.custody ?? '')
      .trim()
      .toUpperCase() === CUSTODY_SELLER_DIRECT
  ) {
    return true;
  }
  if (
    String(tx.status ?? '')
      .trim()
      .toUpperCase() === CASH_COLLECTED_STATUS
  ) {
    return true;
  }
  if (/^CASH_/i.test(String(tx.reference ?? '').trim())) {
    return true;
  }
  return false;
}

export function validateConfirmedOnlineCollection(
  tx: CustodyTransactionLike | null | undefined,
  expectedOrder?: ExpectedOrderLike | null,
): { ok: true } | { ok: false; reason: string } {
  if (!tx) {
    return { ok: false, reason: 'Payment transaction is missing.' };
  }

  if (isCashTransactionLike(tx)) {
    return {
      ok: false,
      reason:
        'Cash and seller-direct receipts are not held by platform escrow.',
    };
  }

  const provider = String(tx.provider ?? '')
    .trim()
    .toUpperCase();
  if (!ONLINE_CUSTODY_PROVIDERS.has(provider)) {
    return {
      ok: false,
      reason: `Provider "${tx.provider || 'UNKNOWN'}" is not an online escrow provider.`,
    };
  }

  const custody =
    tx.custody != null
      ? String(tx.custody).trim().toUpperCase()
      : CUSTODY_PLATFORM_ESCROW;
  if (custody !== CUSTODY_PLATFORM_ESCROW) {
    return {
      ok: false,
      reason: `Transaction custody "${tx.custody}" cannot fund platform escrow or payouts.`,
    };
  }

  const status = String(tx.status ?? '')
    .trim()
    .toUpperCase();
  if (status !== 'SUCCESS') {
    return {
      ok: false,
      reason: `Transaction status must be SUCCESS (got "${tx.status || 'UNKNOWN'}").`,
    };
  }

  const reference = String(tx.reference ?? '').trim();
  if (!reference || /^CASH_/i.test(reference)) {
    return {
      ok: false,
      reason: 'Transaction does not carry a valid online payment reference.',
    };
  }

  if (isSyntheticProviderRef(tx.provider_ref)) {
    return {
      ok: false,
      reason:
        'Transaction is missing a confirmed payment gateway provider reference.',
    };
  }

  if (!tx.verified_at) {
    return {
      ok: false,
      reason:
        'Transaction has not been verified against the online payment provider.',
    };
  }

  const verifiedCurrency = String(tx.verified_currency ?? '')
    .trim()
    .toUpperCase();
  if (verifiedCurrency !== 'GHS') {
    return {
      ok: false,
      reason: `Verified payment currency must be GHS (got "${tx.verified_currency || 'UNSET'}").`,
    };
  }

  const txPesewas = toPesewas(tx.amount);
  if (!Number.isFinite(txPesewas) || txPesewas <= 0) {
    return {
      ok: false,
      reason: 'Transaction amount must be a positive value.',
    };
  }

  const verifiedPesewas = toPesewas(tx.verified_amount);
  if (
    !Number.isFinite(verifiedPesewas) ||
    Math.abs(verifiedPesewas - txPesewas) > 1
  ) {
    return {
      ok: false,
      reason:
        'Verified gateway collection amount does not match transaction amount.',
    };
  }

  if (expectedOrder) {
    if (tx.order_id && tx.order_id !== expectedOrder.id) {
      return {
        ok: false,
        reason: 'Transaction is bound to a different order.',
      };
    }
    if (expectedOrder.total_amount != null) {
      const orderPesewas = toPesewas(expectedOrder.total_amount);
      if (
        !Number.isFinite(orderPesewas) ||
        Math.abs(orderPesewas - txPesewas) > 1
      ) {
        return {
          ok: false,
          reason: 'Transaction amount does not match the order total.',
        };
      }
    }
  }

  return { ok: true };
}

export function isConfirmedOnlineCollection(
  tx: CustodyTransactionLike | null | undefined,
  expectedOrder?: ExpectedOrderLike | null,
): boolean {
  return validateConfirmedOnlineCollection(tx, expectedOrder).ok;
}

export function assertConfirmedOnlineCollection(
  tx: CustodyTransactionLike | null | undefined,
  expectedOrder?: ExpectedOrderLike | null,
  context?: string,
): void {
  const check = validateConfirmedOnlineCollection(tx, expectedOrder);
  if (!check.ok) {
    const prefix = context ? `${context}: ` : '';
    throw new BadRequestException(`${prefix}${check.reason}`);
  }
}

export function assertVerifiedPaystackGatewayPayload(params: {
  gatewayResponse: any;
  expectedReference: string;
  expectedAmountGhs: Prisma.Decimal | number | string;
  expectedCurrency?: string;
  expectedOrderId?: string;
}): {
  providerRef: string;
  verifiedAmountGhs: Prisma.Decimal;
  verifiedCurrency: string;
  verifiedAt: Date;
} {
  const { gatewayResponse } = params;
  const verifyData = gatewayResponse?.data;
  const isSuccess =
    gatewayResponse?.status === true &&
    String(verifyData?.status ?? '').toLowerCase() === 'success';

  if (!isSuccess) {
    throw new BadRequestException(
      'Paystack could not confirm a successful payment for this reference.',
    );
  }

  const providerRef =
    verifyData?.id != null ? String(verifyData.id).trim() : '';
  if (isSyntheticProviderRef(providerRef)) {
    throw new BadRequestException(
      'Paystack verification response is missing a valid gateway transaction ID.',
    );
  }

  const expectedRef = String(params.expectedReference ?? '').trim();
  const returnedRef = String(verifyData?.reference ?? '').trim();
  if (!expectedRef || !returnedRef || returnedRef !== expectedRef) {
    throw new BadRequestException(
      'Paystack verification reference does not match the transaction reference.',
    );
  }

  const expectedCurrency = String(params.expectedCurrency || 'GHS')
    .trim()
    .toUpperCase();
  const paidCurrency = String(verifyData?.currency ?? '')
    .trim()
    .toUpperCase();
  if (paidCurrency !== expectedCurrency) {
    throw new BadRequestException(
      `Paystack currency mismatch: expected ${expectedCurrency}, received ${paidCurrency || 'UNKNOWN'}.`,
    );
  }

  const expectedPesewas = toPesewas(params.expectedAmountGhs);
  const rawPaidPesewas = Number(verifyData?.amount);
  if (
    !Number.isFinite(expectedPesewas) ||
    expectedPesewas <= 0 ||
    !Number.isFinite(rawPaidPesewas) ||
    Math.abs(Math.round(rawPaidPesewas) - expectedPesewas) > 1
  ) {
    throw new BadRequestException(
      'Paystack verified amount does not match the order total.',
    );
  }

  const rawMetadataOrderId =
    verifyData?.metadata && typeof verifyData.metadata === 'object'
      ? (verifyData.metadata as Record<string, unknown>).order_id
      : undefined;
  const metadataOrderId =
    typeof rawMetadataOrderId === 'string' ||
    typeof rawMetadataOrderId === 'number'
      ? String(rawMetadataOrderId).trim()
      : '';
  if (
    params.expectedOrderId &&
    metadataOrderId !== '' &&
    metadataOrderId !== params.expectedOrderId
  ) {
    throw new BadRequestException(
      'Paystack transaction is already bound to a different order.',
    );
  }

  const parsedPaidAt = verifyData?.paid_at
    ? new Date(verifyData.paid_at)
    : null;
  const verifiedAt =
    parsedPaidAt && !Number.isNaN(parsedPaidAt.getTime())
      ? parsedPaidAt
      : new Date();

  const verifiedAmountGhs = new Prisma.Decimal(
    (Math.round(rawPaidPesewas) / 100).toFixed(2),
  );

  return {
    providerRef,
    verifiedAmountGhs,
    verifiedCurrency: paidCurrency,
    verifiedAt,
  };
}
