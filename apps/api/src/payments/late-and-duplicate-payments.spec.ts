import { HttpService } from '@nestjs/axios';
import { of } from 'rxjs';
import { Prisma } from '@prisma/client';
import { PaymentsService } from './payments.service';
import { PaymentsRepository } from './payments.repository';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { StockHoldsService } from './stock-holds.service';

describe('Late Approval & Duplicate Payments Auto-Refund (T3.4)', () => {
  let httpPostMock: jest.Mock;
  let repoMock: Record<string, jest.Mock>;
  let smsMock: { sendSms: jest.Mock };
  let stockHoldsMock: {
    convertForOrder: jest.Mock;
    releaseForOrders: jest.Mock;
    tryReacquireForLatePayment: jest.Mock;
  };
  let service: PaymentsService;

  beforeEach(() => {
    httpPostMock = jest.fn().mockReturnValue(
      of({
        data: {
          status: true,
          data: { id: 700123, reference: 'PS_REFUND_700123' },
        },
      }),
    );
    repoMock = {
      updateGuestPayment: jest.fn().mockResolvedValue({}),
      findRefundByIdempotencyKey: jest.fn().mockResolvedValue(null),
      createRefund: jest.fn().mockImplementation(async (data) => ({
        id: 'refund-row-1',
        ...data,
      })),
      updateRefundProviderState: jest.fn().mockResolvedValue({}),
      claimRefundFinalization: jest.fn().mockResolvedValue(true),
      markRefundFailed: jest.fn().mockResolvedValue(true),
      createLedgerEntry: jest.fn().mockResolvedValue({}),
      upsertVendorBalanceSnapshot: jest.fn().mockResolvedValue({}),
      postLedgerEntriesAndApplyBalance: jest
        .fn()
        .mockResolvedValue({ applied: true, snapshot: {} }),
      updateTransactionStatus: jest.fn().mockResolvedValue({}),
      finalizeOrderInventory: jest.fn().mockResolvedValue({}),
      findTransactionByReference: jest.fn().mockResolvedValue(null),
      findOrderWithDetails: jest.fn().mockResolvedValue(null),
      findLowStockProductsForOrder: jest.fn().mockResolvedValue([]),
    };
    smsMock = {
      sendSms: jest.fn().mockResolvedValue({ sent: true, id: 'sms-refund-1' }),
    };
    stockHoldsMock = {
      convertForOrder: jest.fn().mockResolvedValue(true),
      releaseForOrders: jest.fn().mockResolvedValue(1),
      tryReacquireForLatePayment: jest.fn().mockResolvedValue(false),
    };

    service = new PaymentsService(
      { post: httpPostMock, get: jest.fn() } as unknown as HttpService,
      repoMock as unknown as PaymentsRepository,
      {} as unknown as EmailService,
      { record: jest.fn() } as unknown as AuditLogService,
      { emit: jest.fn() } as unknown as OrderEventsService,
      { create: jest.fn() } as unknown as NotificationService,
      { secretKey: 'sk_test_123', baseUrl: 'https://api.paystack.co' },
      smsMock as unknown as SmsClient,
      new PaymentStateMachineService(),
      stockHoldsMock as unknown as StockHoldsService,
    );
  });

  it('automatically refunds late approval after order expiry when stock is gone, stores refund ref, notifies buyer via SMS, and creates no escrow', async () => {
    stockHoldsMock.tryReacquireForLatePayment.mockResolvedValueOnce(false);

    const expiredPayment = {
      id: 'pay-late-1',
      reference: 'GPAY_LATE_1',
      amount: new Prisma.Decimal('120.00'),
      currency: 'GHS',
      state: 'expired',
      contact_phone_e164: '+233241234567',
      wallet_phone_e164: '+233241234567',
      provider_ref: null,
      orders: [
        {
          id: 'ord-late-1',
          status: 'CANCELLED',
          total_amount: new Prisma.Decimal('120.00'),
          transaction: {
            id: 'txn-late-1',
            reference: 'GPAY_LATE_1',
            status: 'FAILED',
          },
        },
      ],
    };

    const res = await service.handleGuestChargeSuccess(expiredPayment, {
      id: 888001,
      reference: 'GPAY_LATE_1',
      amount: 12000,
      currency: 'GHS',
    });

    expect(res.outcome).toBe('late_refunded');
    expect(res.refundRef).toMatch(/^AUTOREF_/);
    expect(httpPostMock).toHaveBeenCalledWith(
      '/refund',
      expect.objectContaining({
        transaction: '888001',
        amount: 12000,
      }),
    );
    expect(repoMock.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        order_id: 'ord-late-1',
        transaction_id: 'txn-late-1',
        status: 'PENDING',
      }),
    );
    expect(repoMock.updateRefundProviderState).toHaveBeenCalledWith(
      'refund-row-1',
      expect.objectContaining({
        status: 'PROCESSING',
        provider_ref: '700123',
      }),
    );
    expect(repoMock.updateGuestPayment).toHaveBeenCalledWith('pay-late-1', {
      refund_ref: res.refundRef,
    });
    expect(smsMock.sendSms).toHaveBeenCalledWith(
      '+233241234567',
      expect.stringContaining('automatic refund'),
    );
    // Strictly zero escrow ledger records created
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
    expect(repoMock.upsertVendorBalanceSnapshot).not.toHaveBeenCalled();
    expect(repoMock.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
  });

  it('automatically refunds duplicate charge with a different provider_ref on an already-paid payment without creating double escrow', async () => {
    const alreadyPaidPayment = {
      id: 'pay-dup-1',
      reference: 'GPAY_DUP_1',
      amount: new Prisma.Decimal('95.00'),
      currency: 'GHS',
      state: 'paid',
      contact_phone_e164: '+233501234567',
      wallet_phone_e164: '+233501234567',
      provider_ref: '111111',
      orders: [
        {
          id: 'ord-dup-1',
          status: 'PAID',
          total_amount: new Prisma.Decimal('95.00'),
          transaction: {
            id: 'txn-dup-1',
            reference: 'GPAY_DUP_1',
            status: 'SUCCESS',
          },
        },
      ],
    };

    const res = await service.handleGuestChargeSuccess(alreadyPaidPayment, {
      id: 222222,
      reference: 'GPAY_DUP_1',
      amount: 9500,
      currency: 'GHS',
    });

    expect(res.outcome).toBe('duplicate_refunded');
    expect(res.refundRef).toMatch(/^AUTOREF_/);
    expect(repoMock.updateRefundProviderState).toHaveBeenCalledWith(
      'refund-row-1',
      expect.objectContaining({ provider_ref: '700123', status: 'PROCESSING' }),
    );
    expect(httpPostMock).toHaveBeenCalledWith(
      '/refund',
      expect.objectContaining({
        transaction: '222222',
        amount: 9500,
      }),
    );
    expect(repoMock.createRefund).toHaveBeenCalledTimes(1);
    expect(smsMock.sendSms).toHaveBeenCalledWith(
      '+233501234567',
      expect.stringContaining('automatic refund'),
    );
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
  });

  it('automatically refunds a second payment attempt hitting an order that is already PAID', async () => {
    const secondAttemptPayment = {
      id: 'pay-attempt-2',
      reference: 'GPAY_ATTEMPT_2',
      amount: new Prisma.Decimal('95.00'),
      currency: 'GHS',
      state: 'awaiting_approval',
      contact_phone_e164: '+233501234567',
      wallet_phone_e164: '+233501234567',
      provider_ref: null,
      orders: [
        {
          id: 'ord-already-paid',
          status: 'PAID',
          total_amount: new Prisma.Decimal('95.00'),
          transaction: {
            id: 'txn-first-attempt',
            reference: 'GPAY_ATTEMPT_1',
            status: 'SUCCESS',
          },
        },
      ],
    };

    const res = await service.handleGuestChargeSuccess(secondAttemptPayment, {
      id: 333333,
      reference: 'GPAY_ATTEMPT_2',
      amount: 9500,
      currency: 'GHS',
    });

    expect(res.outcome).toBe('duplicate_refunded');
    expect(res.refundRef).toMatch(/^AUTOREF_/);
    expect(repoMock.updateGuestPayment).toHaveBeenCalledWith('pay-attempt-2', {
      refund_ref: res.refundRef,
    });
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
  });
});
