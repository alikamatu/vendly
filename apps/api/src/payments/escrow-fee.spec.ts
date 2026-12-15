import { Prisma } from '@prisma/client';
import {
  ESCROW_FEE_PERCENT,
  computeEscrowFee,
  computeSellerGrossFromTx,
} from './escrow-fee.util';
import { PaymentsService } from './payments.service';

describe('escrow-fee.util', () => {
  it('computes a 2% buyer escrow fee rounded to 2 decimal places when enabled', () => {
    expect(ESCROW_FEE_PERCENT).toBe(2);
    expect(computeEscrowFee(100, true).toNumber()).toBe(2);
    expect(
      computeEscrowFee(new Prisma.Decimal('125.50'), true).toNumber(),
    ).toBe(2.51);
    expect(computeEscrowFee(33.33, true).toNumber()).toBe(0.67);
  });

  it('returns 0.00 when escrow protection is disabled (direct pay)', () => {
    expect(computeEscrowFee(100, false).toNumber()).toBe(0);
    expect(
      computeEscrowFee(new Prisma.Decimal('250.00'), false).toNumber(),
    ).toBe(0);
  });

  it('subtracts platform-retained buyer escrow fee from tx amount when computing seller gross', () => {
    // Buyer paid GH₵ 102.00 (GH₵ 100 order + GH₵ 2.00 escrow fee) -> seller gross is GH₵ 100.00
    expect(computeSellerGrossFromTx(102, 2).toNumber()).toBe(100);
    // Direct pay order (GH₵ 0 escrow fee) -> seller gross equals tx amount
    expect(computeSellerGrossFromTx(100, 0).toNumber()).toBe(100);
    // Legacy orders with null/undefined escrow_fee -> seller gross equals tx amount
    expect(computeSellerGrossFromTx(100, null).toNumber()).toBe(100);
    expect(computeSellerGrossFromTx(100, undefined).toNumber()).toBe(100);
  });
});

describe('Optional escrow direct-pay immediate release', () => {
  function makeService(escrowEnabled: boolean) {
    const repoMock = {
      settlePaidOrderAtomically: jest.fn().mockResolvedValue({
        ledgerApplied: true,
        outboxJobs: [],
        escrowEnabled,
      }),
    };
    const service = new PaymentsService(
      {} as any,
      repoMock as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const releaseSpy = jest
      .spyOn(service, 'releaseEscrowForOrder')
      .mockResolvedValue({
        outcome: 'RELEASED',
        orderId: 'ord-direct-1',
        shouldDispatchTransfer: false,
      });
    jest
      .spyOn(service as any, 'dispatchSettlementNotifications')
      .mockResolvedValue(undefined);
    return { service, repoMock, releaseSpy };
  }

  it('immediately triggers direct payout release when buyer opted out of escrow (escrowEnabled = false)', async () => {
    const { service, releaseSpy } = makeService(false);

    await (service as any).settlePaidOrder(
      'ord-direct-1',
      'tx-direct-1',
      '123456789',
      'ORD_DIRECT_1',
      {
        verifiedAmount: new Prisma.Decimal('100.00'),
        verifiedCurrency: 'GHS',
        verifiedAt: new Date(),
      },
    );

    expect(releaseSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalledWith('ord-direct-1', {
      releaseReason: 'DIRECT_NO_ESCROW',
      completeOrder: false,
    });
  });

  it('keeps funds in escrow hold when buyer kept escrow enabled (escrowEnabled = true)', async () => {
    const { service, releaseSpy } = makeService(true);

    await (service as any).settlePaidOrder(
      'ord-escrow-1',
      'tx-escrow-1',
      '987654321',
      'ORD_ESCROW_1',
      {
        verifiedAmount: new Prisma.Decimal('102.00'),
        verifiedCurrency: 'GHS',
        verifiedAt: new Date(),
      },
    );

    expect(releaseSpy).not.toHaveBeenCalled();
  });
});
