import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';

describe('PaymentReconciliationService (T3.2)', () => {
  const expiredPayment = {
    id: 'pay-lost-webhook-1',
    reference: 'GPAY_LOST_1',
    amount: new Prisma.Decimal('200.00'),
    currency: 'GHS',
    state: 'awaiting_approval',
    contact_phone_e164: '+233241234567',
    wallet_phone_e164: '+233241234567',
    provider_ref: null,
    expires_at: new Date(Date.now() - 60_000),
    orders: [
      {
        id: 'ord-lost-1',
        status: 'AWAITING_PAYMENT',
        total_amount: new Prisma.Decimal('200.00'),
        transaction: {
          id: 'txn-lost-1',
          reference: 'GPAY_LOST_1',
          status: 'PENDING',
        },
      },
    ],
  };

  let prismaMock: { payment: { findMany: jest.Mock } };
  let httpGetMock: jest.Mock;
  let paymentsServiceMock: {
    handleGuestChargeSuccess: jest.Mock;
    handleGuestChargeFailure: jest.Mock;
  };
  let service: PaymentReconciliationService;

  beforeEach(() => {
    prismaMock = {
      payment: { findMany: jest.fn().mockResolvedValue([expiredPayment]) },
    };
    httpGetMock = jest.fn();
    paymentsServiceMock = {
      handleGuestChargeSuccess: jest
        .fn()
        .mockResolvedValue({ outcome: 'settled' }),
      handleGuestChargeFailure: jest.fn().mockResolvedValue(undefined),
    };
    service = new PaymentReconciliationService(
      prismaMock as unknown as PrismaService,
      { get: httpGetMock } as unknown as HttpService,
      paymentsServiceMock as unknown as PaymentsService,
    );
  });

  it('recovers a simulated lost webhook when Paystack verify returns success', async () => {
    httpGetMock.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            id: 999888,
            reference: 'GPAY_LOST_1',
            status: 'success',
            amount: 20000,
            currency: 'GHS',
          },
        },
      }),
    );

    const summary = await service.reconcileExpiredPendingPayments();

    expect(httpGetMock).toHaveBeenCalledWith(
      '/transaction/verify/GPAY_LOST_1',
      expect.any(Object),
    );
    expect(paymentsServiceMock.handleGuestChargeSuccess).toHaveBeenCalledWith(
      expiredPayment,
      expect.objectContaining({
        id: 999888,
        amount: 20000,
        currency: 'GHS',
      }),
    );
    expect(summary).toEqual({
      checked: 1,
      recoveredPaid: 1,
      markedFailed: 0,
      markedExpired: 0,
      errors: 0,
    });
  });

  it('marks payment failed when Paystack verify returns failed', async () => {
    httpGetMock.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            reference: 'GPAY_LOST_1',
            status: 'failed',
            gateway_response: 'Wrong PIN entered',
          },
        },
      }),
    );

    const summary = await service.reconcileExpiredPendingPayments();

    expect(paymentsServiceMock.handleGuestChargeFailure).toHaveBeenCalledWith(
      expiredPayment,
      'Wrong PIN entered',
      'failed',
    );
    expect(summary.markedFailed).toBe(1);
  });

  it('marks payment expired when Paystack verify returns abandoned or 404 past expiry', async () => {
    httpGetMock.mockReturnValue(
      throwError(() => ({ response: { status: 404 } })),
    );

    const summary = await service.reconcileExpiredPendingPayments();

    expect(paymentsServiceMock.handleGuestChargeFailure).toHaveBeenCalledWith(
      expiredPayment,
      'Mobile Money approval timed out',
      'expired',
    );
    expect(summary.markedExpired).toBe(1);
  });
});
