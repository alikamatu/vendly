import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import * as Sentry from '@sentry/nestjs';
import { PaymentsService } from './payments.service';

jest.mock('@sentry/nestjs', () => ({
  captureMessage: jest.fn(),
  captureException: jest.fn(),
  withScope: jest.fn((cb: (scope: any) => void) =>
    cb({ setTag: jest.fn(), setContext: jest.fn() }),
  ),
}));

interface InMemoryRefund {
  id: string;
  order_id: string;
  transaction_id: string;
  reference: string;
  idempotency_key: string | null;
  amount: number;
  currency: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED';
  reason: string | null;
  provider: string;
  provider_ref: string | null;
  provider_status: string | null;
  failure_reason: string | null;
  finalized_at: Date | null;
  customer_note: string | null;
  merchant_note: string | null;
  order?: any;
  transaction?: any;
}

function createHarness(options?: {
  txnAmount?: number;
  orderStatus?: string;
  txnStatus?: string;
  provider?: string;
}) {
  const txnAmount = options?.txnAmount ?? 100;
  const order: any = {
    id: 'ord-111111',
    buyer_id: 'buyer-1',
    status: options?.orderStatus ?? 'PAID',
    total_amount: txnAmount,
    customer_name: 'Ama Buyer',
    customer_phone: '0241234567',
    buyer: {
      id: 'buyer-1',
      full_name: 'Ama Buyer',
      email: 'ama@example.com',
    },
    created_at: new Date('2026-12-10T10:00:00Z'),
    transaction: {
      id: 'txn-1',
      order_id: 'ord-111111',
      reference: 'PAY_REF_100',
      provider_ref: 'PS_TXN_100',
      amount: txnAmount,
      status: options?.txnStatus ?? 'SUCCESS',
      provider: options?.provider ?? 'PAYSTACK',
      payout: { id: 'payout-1', status: 'PENDING', metadata: {} },
    },
    items: [
      {
        id: 'item-1',
        quantity: 1,
        price: txnAmount,
        product: {
          id: 'prod-1',
          title: 'Sneakers',
          image_urls: [],
          seller: {
            id: 'seller-1',
            user_id: 'seller-user-1',
            store_name: 'Accra Kicks',
            user: { email: 'seller@example.com', full_name: 'Kofi Seller' },
          },
        },
        variant: null,
      },
    ],
  };

  const refunds: InMemoryRefund[] = [];
  const ledgerRefs = new Set<string>();
  const callLog: string[] = [];

  const repo: any = {
    findOrderWithDetails: jest.fn(async (id: string) =>
      id === order.id ? order : null,
    ),
    findRefundsByTransactionId: jest.fn(async (txnId: string) =>
      refunds.filter((r) => r.transaction_id === txnId),
    ),
    findRefundById: jest.fn(async (id: string) => {
      const r = refunds.find((x) => x.id === id);
      return r ? { ...r, order, transaction: order.transaction } : null;
    }),
    findRefundByReference: jest.fn(async (ref: string) => {
      const r = refunds.find((x) => x.reference === ref);
      return r ? { ...r, order, transaction: order.transaction } : null;
    }),
    findRefundByIdempotencyKey: jest.fn(async (key: string) => {
      const r = refunds.find((x) => x.idempotency_key === key);
      return r ? { ...r, order, transaction: order.transaction } : null;
    }),
    findRefundsByProviderRef: jest.fn(async (providerRef: string) =>
      refunds
        .filter((x) => x.provider_ref === providerRef)
        .map((r) => ({ ...r, order, transaction: order.transaction })),
    ),
    findPendingRefundsByTransactionRefAndAmount: jest.fn(
      async (txnRef: string, amountGhs: number) =>
        refunds
          .filter(
            (r) =>
              (r.status === 'PENDING' || r.status === 'PROCESSING') &&
              r.provider_ref === null &&
              Math.round(r.amount * 100) === Math.round(amountGhs * 100) &&
              (order.transaction.provider_ref === txnRef ||
                order.transaction.reference === txnRef),
          )
          .map((r) => ({ ...r, order, transaction: order.transaction })),
    ),
    createRefund: jest.fn(async (data: any) => {
      callLog.push('createRefund');
      if (
        data.idempotency_key &&
        refunds.some((r) => r.idempotency_key === data.idempotency_key)
      ) {
        const err: any = new Error('Unique constraint failed');
        err.code = 'P2002';
        throw err;
      }
      const row: InMemoryRefund = {
        id: `ref-id-${refunds.length + 1}`,
        order_id: data.order_id,
        transaction_id: data.transaction_id,
        reference: data.reference,
        idempotency_key: data.idempotency_key ?? null,
        amount: Number(data.amount),
        currency: data.currency || 'GHS',
        status: data.status ?? 'PENDING',
        reason: data.reason ?? null,
        provider: data.provider || 'PAYSTACK',
        provider_ref: data.provider_ref ?? null,
        provider_status: data.provider_status ?? null,
        failure_reason: data.failure_reason ?? null,
        finalized_at: data.finalized_at ?? null,
        customer_note: data.customer_note ?? null,
        merchant_note: data.merchant_note ?? null,
      };
      refunds.push(row);
      return { ...row };
    }),
    updateRefundProviderState: jest.fn(async (id: string, data: any) => {
      const r = refunds.find((x) => x.id === id);
      if (!r) throw new Error('Not found');
      if (data.status) r.status = data.status;
      if (data.provider_ref) r.provider_ref = data.provider_ref;
      if (data.provider_status !== undefined)
        r.provider_status = data.provider_status;
      if (data.failure_reason !== undefined)
        r.failure_reason = data.failure_reason;
      return { ...r };
    }),
    claimRefundFinalization: jest.fn(async (id: string, details: any) => {
      const r = refunds.find((x) => x.id === id);
      if (
        !r ||
        (r.status !== 'PENDING' && r.status !== 'PROCESSING') ||
        r.finalized_at !== null
      ) {
        return false;
      }
      r.status = 'SUCCESS';
      r.finalized_at = new Date();
      r.failure_reason = null;
      if (details?.provider_ref) r.provider_ref = details.provider_ref;
      if (details?.provider_status) r.provider_status = details.provider_status;
      return true;
    }),
    markRefundFailed: jest.fn(async (id: string, details: any) => {
      const r = refunds.find((x) => x.id === id);
      if (!r || (r.status !== 'PENDING' && r.status !== 'PROCESSING')) {
        return false;
      }
      r.status = 'FAILED';
      r.failure_reason = details.failure_reason;
      if (details.provider_ref) r.provider_ref = details.provider_ref;
      if (details.provider_status) r.provider_status = details.provider_status;
      return true;
    }),
    holdPendingPayoutsForRefund: jest.fn(async () => {
      callLog.push('holdPendingPayoutsForRefund');
      return [order.transaction.payout];
    }),
    releaseRefundPayoutHold: jest.fn(async () => {
      callLog.push('releaseRefundPayoutHold');
      return [order.transaction.payout];
    }),
    cancelPendingPayoutsForTransaction: jest.fn(async () => {
      callLog.push('cancelPendingPayoutsForTransaction');
      return [order.transaction.payout];
    }),
    updateOrderStatus: jest.fn(async (_id: string, status: string) => {
      order.status = status;
    }),
    updateTransactionRefund: jest.fn(async (_id: string, status: string) => {
      order.transaction.status = status;
    }),
    updateReturnRequestOnRefund: jest.fn(async () => ({})),
    updateReturnRequestRefundPending: jest.fn(async () => ({})),
    restoreOrderInventory: jest.fn(async () => {
      callLog.push('restoreOrderInventory');
    }),
    findSellerByOrder: jest.fn(async () => 'seller-1'),
    createLedgerEntryIfAbsent: jest.fn(async (data: any) => {
      if (ledgerRefs.has(data.reference)) {
        return { created: false };
      }
      ledgerRefs.add(data.reference);
      return { created: true };
    }),
    upsertVendorBalanceSnapshot: jest.fn(async () => ({})),
    postLedgerEntriesAndApplyBalance: jest.fn(async (input: any) => {
      const primary = input.entries[0];
      if (primary && ledgerRefs.has(primary.reference)) {
        return { applied: false, snapshot: {} };
      }
      for (const e of input.entries) {
        ledgerRefs.add(e.reference);
      }
      return { applied: true, snapshot: {} };
    }),
    createPaymentLog: jest.fn(async () => ({})),
  };

  const httpService: any = {
    post: jest.fn(),
    get: jest.fn(),
  };

  const emailService: any = {
    sendOrderStatusUpdate: jest.fn().mockResolvedValue(undefined),
    sendSellerOrderStatusUpdate: jest.fn().mockResolvedValue(undefined),
    sendSellerOrderStatusNotification: jest.fn().mockResolvedValue(undefined),
  };

  const auditLogs: any = {
    record: jest.fn().mockResolvedValue(undefined),
  };

  const orderEvents: any = {
    emit: jest.fn(),
  };

  const notifications: any = {
    create: jest.fn().mockResolvedValue(undefined),
  };

  const sms: any = {
    sendSms: jest.fn().mockResolvedValue({ sent: true }),
  };

  const service = new PaymentsService(
    httpService,
    repo,
    emailService,
    auditLogs,
    orderEvents,
    notifications,
    { secretKey: 'sk_test_123', baseUrl: 'https://api.paystack.co' },
    sms,
  );

  return {
    service,
    repo,
    httpService,
    emailService,
    auditLogs,
    orderEvents,
    notifications,
    sms,
    order,
    refunds,
    callLog,
  };
}

describe('PaymentsService refund lifecycle & reconciliation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects invalid refund amounts (GH₵101 on GH₵100 order, zero, negative, >2 decimals) without contacting Paystack', async () => {
    const h = createHarness({ txnAmount: 100 });

    await expect(
      h.service.refundTransaction({ orderId: h.order.id, amount: 101 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      h.service.refundTransaction({ orderId: h.order.id, amount: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      h.service.refundTransaction({ orderId: h.order.id, amount: -25 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      h.service.refundTransaction({ orderId: h.order.id, amount: 25.125 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(h.httpService.post).not.toHaveBeenCalled();
    expect(h.repo.createRefund).not.toHaveBeenCalled();
  });

  it('handles provider rejection (4xx) on GH₵25 refund without faking SUCCESS, cancelling payouts, restoring stock, or notifying buyer', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockImplementation(() => {
      h.callLog.push('paystack.post');
      return throwError(() => ({
        response: {
          status: 400,
          data: { status: false, message: 'Transaction cannot be refunded' },
        },
        message: 'Request failed with status code 400',
      }));
    });

    await expect(
      h.service.refundTransaction({
        orderId: h.order.id,
        amount: 25,
        reason: 'Partial damage',
        idempotencyKey: 'idem-reject-1',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);

    // Pre-recorded PENDING before provider call
    expect(h.callLog.indexOf('createRefund')).toBeLessThan(
      h.callLog.indexOf('paystack.post'),
    );
    expect(h.callLog.indexOf('holdPendingPayoutsForRefund')).toBeLessThan(
      h.callLog.indexOf('paystack.post'),
    );

    // Refund marked FAILED, payout hold released, NO terminal financial side effects
    expect(h.refunds).toHaveLength(1);
    expect(h.refunds[0].status).toBe('FAILED');
    expect(h.refunds[0].amount).toBe(25);
    expect(h.repo.releaseRefundPayoutHold).toHaveBeenCalledTimes(1);
    expect(h.repo.cancelPendingPayoutsForTransaction).not.toHaveBeenCalled();
    expect(h.repo.restoreOrderInventory).not.toHaveBeenCalled();
    expect(h.repo.updateOrderStatus).not.toHaveBeenCalled();
    expect(h.repo.updateReturnRequestOnRefund).not.toHaveBeenCalled();
    expect(h.repo.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
    expect(h.notifications.create).not.toHaveBeenCalled();
    expect(h.orderEvents.emit).not.toHaveBeenCalled();
    expect(h.emailService.sendOrderStatusUpdate).not.toHaveBeenCalled();
  });

  it('keeps provider timeouts PENDING for reconciliation with payout held, then finalizes when refund.processed arrives', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockReturnValue(
      throwError(() => ({
        code: 'ECONNABORTED',
        message: 'timeout of 10000ms exceeded',
      })),
    );

    const res = await h.service.refundTransaction({
      orderId: h.order.id,
      amount: 25,
      reason: 'Late delivery partial refund',
      idempotencyKey: 'idem-timeout-1',
    });

    expect(res.success).toBe(false);
    expect(res.status).toBe('PENDING');
    expect(res.pendingReconciliation).toBe(true);
    expect(h.refunds[0].status).toBe('PENDING');
    expect(h.refunds[0].provider_ref).toBeNull();
    expect(h.repo.holdPendingPayoutsForRefund).toHaveBeenCalledTimes(1);
    expect(h.repo.releaseRefundPayoutHold).not.toHaveBeenCalled();
    expect(h.repo.cancelPendingPayoutsForTransaction).not.toHaveBeenCalled();
    expect(h.repo.restoreOrderInventory).not.toHaveBeenCalled();
    expect(h.notifications.create).not.toHaveBeenCalled();

    // Idempotent replay while still PENDING does NOT call Paystack again
    const replay = await h.service.refundTransaction({
      orderId: h.order.id,
      amount: 25,
      idempotencyKey: 'idem-timeout-1',
    });
    expect(replay.pendingReconciliation).toBe(true);
    expect(h.httpService.post).toHaveBeenCalledTimes(1);

    // Later Paystack confirms via webhook matching transaction_reference + exact pesewas amount
    await (h.service as any).processRefundProcessed({
      id: 777111,
      transaction_reference: 'PS_TXN_100',
      amount: 2500,
      status: 'processed',
    });

    expect(h.refunds[0].status).toBe('SUCCESS');
    expect(h.refunds[0].provider_ref).toBe('777111');
    expect(h.order.status).toBe('PARTIALLY_REFUNDED');
    expect(h.repo.cancelPendingPayoutsForTransaction).toHaveBeenCalledTimes(1);
    // Partial GH₵25 refund does NOT restore entire order inventory
    expect(h.repo.restoreOrderInventory).not.toHaveBeenCalled();
    expect(h.repo.postLedgerEntriesAndApplyBalance).toHaveBeenCalledTimes(1);
    expect(h.notifications.create).toHaveBeenCalled();
  });

  it('handles accepted-but-pending refund followed by confirmed refund.processed and ignores duplicate confirmation', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockReturnValue(
      of({
        data: {
          status: true,
          message: 'Refund has been queued for processing',
          data: { id: 987654, status: 'pending' },
        },
      }),
    );

    const res = await h.service.refundTransaction({
      orderId: h.order.id,
      amount: 100,
      reason: 'Item damaged',
      idempotencyKey: 'idem-pending-full',
    });

    expect(res.success).toBe(false);
    expect(res.status).toBe('PROCESSING');
    expect(res.pendingReconciliation).toBe(true);
    expect(h.refunds[0].status).toBe('PROCESSING');
    expect(h.refunds[0].provider_ref).toBe('987654');
    // No financial finalization yet
    expect(h.repo.cancelPendingPayoutsForTransaction).not.toHaveBeenCalled();
    expect(h.repo.restoreOrderInventory).not.toHaveBeenCalled();
    expect(h.repo.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
    expect(h.notifications.create).not.toHaveBeenCalled();

    // First confirmation webhook matches explicitly by provider ID 987654
    await (h.service as any).processRefundProcessed({
      id: 987654,
      reference: 'PAYSTACK_UNRELATED_REF',
      status: 'processed',
      amount: 10000,
    });

    expect(h.refunds[0].status).toBe('SUCCESS');
    expect(h.order.status).toBe('REFUNDED');
    expect(h.repo.cancelPendingPayoutsForTransaction).toHaveBeenCalledTimes(1);
    expect(h.repo.restoreOrderInventory).toHaveBeenCalledTimes(1);
    expect(h.repo.postLedgerEntriesAndApplyBalance).toHaveBeenCalledTimes(1);
    expect(h.repo.updateReturnRequestOnRefund).toHaveBeenCalledTimes(1);
    expect(h.orderEvents.emit).toHaveBeenCalledTimes(1);

    // Duplicate confirmation webhook is strictly a no-op
    await (h.service as any).processRefundProcessed({
      id: 987654,
      status: 'processed',
      amount: 10000,
    });

    expect(h.repo.cancelPendingPayoutsForTransaction).toHaveBeenCalledTimes(1);
    expect(h.repo.restoreOrderInventory).toHaveBeenCalledTimes(1);
    expect(h.repo.postLedgerEntriesAndApplyBalance).toHaveBeenCalledTimes(1);
    expect(h.orderEvents.emit).toHaveBeenCalledTimes(1);
  });

  it('handles accepted-but-pending refund followed by later refund.failed without mutating order, stock, or ledger', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockReturnValue(
      of({
        data: {
          status: true,
          data: { id: 555222, status: 'pending' },
        },
      }),
    );

    const res = await h.service.refundTransaction({
      orderId: h.order.id,
      amount: 100,
      reason: 'Buyer request',
    });

    expect(res.status).toBe('PROCESSING');
    expect(h.refunds[0].provider_ref).toBe('555222');

    await (h.service as any).processRefundFailed({
      id: 555222,
      status: 'failed',
      message: 'Destination MoMo wallet rejected transfer',
    });

    expect(h.refunds[0].status).toBe('FAILED');
    expect(h.order.status).toBe('PAID');
    expect(h.repo.releaseRefundPayoutHold).toHaveBeenCalledTimes(1);
    expect(h.repo.cancelPendingPayoutsForTransaction).not.toHaveBeenCalled();
    expect(h.repo.restoreOrderInventory).not.toHaveBeenCalled();
    expect(h.repo.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
    expect(h.notifications.create).not.toHaveBeenCalled();
  });

  it('alerts Sentry and writes an audit log on unmatched refund callbacks', async () => {
    const h = createHarness({ txnAmount: 100 });

    await (h.service as any).processRefundProcessed({
      id: 9999999,
      reference: 'UNKNOWN_REF',
      transaction_reference: 'UNKNOWN_TXN',
      amount: 5000,
    });

    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining('Unmatched Paystack refund callback'),
      expect.objectContaining({ level: 'error' }),
    );
    expect(h.auditLogs.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'refund.unmatched_webhook',
      }),
    );
    expect(h.repo.claimRefundFinalization).not.toHaveBeenCalled();
  });

  it('does not announce automatic guest refund initiation via SMS when Paystack rejects or times out', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockReturnValueOnce(
      throwError(() => ({
        response: {
          status: 400,
          data: { status: false, message: 'Insufficient balance for refund' },
        },
      })),
    );

    await h.service.issueAutomaticPaystackRefund({
      correlationId: 'gp-1',
      paystackTransactionRef: 'PS_DUP_1',
      amountGhs: 100,
      reason: 'Duplicate payment',
      contactPhoneE164: '+233241234567',
      orderId: h.order.id,
      transactionId: h.order.transaction.id,
    });

    expect(h.refunds[0].status).toBe('FAILED');
    expect(h.sms.sendSms).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalled();

    // Timeout case: stays PENDING and still does NOT send false initiation SMS
    h.httpService.post.mockReturnValueOnce(
      throwError(() => ({ code: 'ETIMEDOUT', message: 'timeout' })),
    );

    await h.service.issueAutomaticPaystackRefund({
      correlationId: 'gp-2',
      paystackTransactionRef: 'PS_DUP_2',
      amountGhs: 100,
      reason: 'Late payment after stock sold out',
      contactPhoneE164: '+233241234567',
      orderId: h.order.id,
      transactionId: h.order.transaction.id,
    });

    expect(h.refunds[1].status).toBe('PENDING');
    expect(h.sms.sendSms).not.toHaveBeenCalled();
  });

  it('blocks second partial refund that exceeds remaining refundable balance across active/confirmed refunds', async () => {
    const h = createHarness({ txnAmount: 100 });
    h.httpService.post.mockReturnValue(
      of({
        data: { status: true, data: { id: 10101, status: 'pending' } },
      }),
    );

    await h.service.refundTransaction({
      orderId: h.order.id,
      amount: 60,
      idempotencyKey: 'partial-1',
    });

    await expect(
      h.service.refundTransaction({
        orderId: h.order.id,
        amount: 50,
        idempotencyKey: 'partial-2',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.httpService.post).toHaveBeenCalledTimes(1);
  });
});
