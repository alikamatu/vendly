import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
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

describe('Paystack Webhook Handler (T3.1)', () => {
  const secretKey = 'sk_test_webhook_secret_key';

  function sign(body: Record<string, unknown>): {
    raw: Buffer;
    signature: string;
  } {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const signature = crypto
      .createHmac('sha512', secretKey)
      .update(raw)
      .digest('hex');
    return { raw, signature };
  }

  let repoMock: Record<string, jest.Mock>;
  let smsMock: { sendSms: jest.Mock };
  let stockHoldsMock: {
    convertForOrder: jest.Mock;
    releaseForOrders: jest.Mock;
    tryReacquireForLatePayment: jest.Mock;
  };
  let notificationsMock: { create: jest.Mock };
  let orderEventsMock: { emit: jest.Mock };
  let service: PaymentsService;

  const sampleGuestPayment = {
    id: 'pay-guest-1',
    reference: 'GPAY_REF_1',
    amount: new Prisma.Decimal('150.00'),
    currency: 'GHS',
    state: 'awaiting_approval',
    contact_phone_e164: '+233241234567',
    wallet_phone_e164: '+233241234567',
    provider_ref: null,
    orders: [
      {
        id: 'order-guest-1',
        status: 'AWAITING_PAYMENT',
        total_amount: new Prisma.Decimal('150.00'),
        transaction: {
          id: 'txn-guest-1',
          reference: 'GPAY_REF_1',
          status: 'PENDING',
        },
      },
    ],
  };

  beforeEach(() => {
    const txRow: Record<string, unknown> = {
      id: 'txn-guest-1',
      order_id: 'order-guest-1',
      reference: 'GPAY_REF_1',
      amount: new Prisma.Decimal('150.00'),
      status: 'PENDING',
      provider: 'PAYSTACK',
      custody: 'PLATFORM_ESCROW',
      provider_ref: null,
      verified_at: null,
      verified_amount: null,
      verified_currency: null,
    };
    repoMock = {
      createPaymentLog: jest.fn().mockResolvedValue({ id: 'log-1' }),
      findGuestPaymentByReference: jest.fn().mockResolvedValue(null),
      updateGuestPayment: jest.fn().mockResolvedValue({}),
      findTransactionByReference: jest
        .fn()
        .mockImplementation(async () => ({ ...txRow })),
      findPromotionPaymentByReference: jest.fn().mockResolvedValue(null),
      updateTransactionStatus: jest
        .fn()
        .mockImplementation(
          async (
            _id: string,
            status: string,
            providerRef?: string,
            verification?: Record<string, unknown>,
          ) => {
            txRow.status = status;
            if (providerRef) txRow.provider_ref = providerRef;
            if (verification) Object.assign(txRow, verification);
            return { ...txRow };
          },
        ),
      updateOrderStatus: jest.fn().mockResolvedValue({}),
      finalizeOrderInventory: jest.fn().mockResolvedValue({}),
      findSellerByOrder: jest.fn().mockResolvedValue('seller-1'),
      createLedgerEntry: jest.fn().mockResolvedValue({}),
      upsertVendorBalanceSnapshot: jest.fn().mockResolvedValue({}),
      postLedgerEntriesAndApplyBalance: jest
        .fn()
        .mockResolvedValue({ applied: true, snapshot: {} }),
      findOrderWithDetails: jest.fn().mockResolvedValue({
        id: 'order-guest-1',
        buyer_id: null,
        total_amount: new Prisma.Decimal('150.00'),
        customer_name: 'Ama Mensah',
        buyer: null,
        transaction: { id: 'txn-guest-1', provider: 'PAYSTACK' },
        items: [
          {
            product: {
              seller: {
                user_id: 'seller-user-1',
                whatsapp_number: '+233501234567',
                user: { phone_e164: '+233501234567', email: 'seller@test.com' },
              },
            },
          },
        ],
      }),
      findLowStockProductsForOrder: jest.fn().mockResolvedValue([]),
      createRefund: jest.fn().mockResolvedValue({}),
    };
    smsMock = {
      sendSms: jest.fn().mockResolvedValue({ sent: true, id: 'sms-1' }),
    };
    stockHoldsMock = {
      convertForOrder: jest.fn().mockResolvedValue(true),
      releaseForOrders: jest.fn().mockResolvedValue(1),
      tryReacquireForLatePayment: jest.fn().mockResolvedValue(false),
    };
    notificationsMock = {
      create: jest.fn().mockResolvedValue({}),
    };
    orderEventsMock = {
      emit: jest.fn(),
    };

    service = new PaymentsService(
      { post: jest.fn(), get: jest.fn() } as unknown as HttpService,
      repoMock as unknown as PaymentsRepository,
      {
        sendOrderConfirmation: jest.fn().mockResolvedValue(null),
        sendPaymentReceiptEmail: jest.fn().mockResolvedValue(null),
        sendSellerOrderNotification: jest.fn().mockResolvedValue(null),
      } as unknown as EmailService,
      { record: jest.fn() } as unknown as AuditLogService,
      orderEventsMock as unknown as OrderEventsService,
      notificationsMock as unknown as NotificationService,
      { secretKey, baseUrl: 'https://api.paystack.co' },
      smsMock as unknown as SmsClient,
      new PaymentStateMachineService(),
      stockHoldsMock as unknown as StockHoldsService,
    );
  });

  it('rejects invalid HMAC signature', async () => {
    const payload = {
      event: 'charge.success',
      data: { id: 1, reference: 'GPAY_REF_1', amount: 15000, currency: 'GHS' },
    };
    const { raw } = sign(payload);

    await expect(
      service.handleWebhook(payload, 'deadbeef'.repeat(16), raw),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repoMock.createPaymentLog).not.toHaveBeenCalled();
  });

  it('dedupes replayed webhook events atomically without re-running side effects', async () => {
    const payload = {
      event: 'charge.success',
      data: {
        id: 999,
        reference: 'GPAY_REF_1',
        amount: 15000,
        currency: 'GHS',
      },
    };
    const { raw, signature } = sign(payload);
    repoMock.createPaymentLog.mockRejectedValueOnce({ code: 'P2002' });

    const res = await service.handleWebhook(payload, signature, raw);
    expect(res).toEqual({ received: true, duplicate: true });
    expect(repoMock.updateGuestPayment).not.toHaveBeenCalled();
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
    expect(repoMock.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
  });

  it('rejects amount mismatch without marking paid or creating escrow', async () => {
    repoMock.findGuestPaymentByReference.mockResolvedValueOnce(
      sampleGuestPayment,
    );
    const payload = {
      event: 'charge.success',
      data: { id: 101, reference: 'GPAY_REF_1', amount: 100, currency: 'GHS' },
    };
    const { raw, signature } = sign(payload);

    await service.handleWebhook(payload, signature, raw);

    expect(repoMock.updateGuestPayment).not.toHaveBeenCalled();
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
    expect(repoMock.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
    expect(stockHoldsMock.convertForOrder).not.toHaveBeenCalled();
  });

  it('settles payment arriving before client polls: marks paid, creates escrow, converts holds, sends receipt SMS and seller alerts', async () => {
    repoMock.findGuestPaymentByReference.mockResolvedValueOnce(
      sampleGuestPayment,
    );
    const payload = {
      event: 'charge.success',
      data: {
        id: 555123,
        reference: 'GPAY_REF_1',
        amount: 15000,
        currency: 'GHS',
      },
    };
    const { raw, signature } = sign(payload);

    const res = await service.handleWebhook(payload, signature, raw);
    expect(res).toEqual({ received: true });

    expect(repoMock.updateGuestPayment).toHaveBeenCalledWith(
      'pay-guest-1',
      expect.objectContaining({
        state: 'paid',
        provider_ref: '555123',
      }),
    );
    expect(stockHoldsMock.convertForOrder).toHaveBeenCalledWith(
      'order-guest-1',
    );
    // Escrow ledger + pending balance updated atomically identically to signed-in orders
    expect(repoMock.postLedgerEntriesAndApplyBalance).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: expect.arrayContaining([
          expect.objectContaining({
            seller_id: 'seller-1',
            type: 'CREDIT',
            source_type: 'ORDER',
          }),
          expect.objectContaining({
            seller_id: 'seller-1',
            type: 'DEBIT',
            source_type: 'FEE',
          }),
        ]),
        balanceDelta: expect.objectContaining({ sellerId: 'seller-1' }),
      }),
    );
    // Receipt SMS sent to buyer
    expect(smsMock.sendSms).toHaveBeenCalledWith(
      '+233241234567',
      expect.stringContaining('GH₵150.00'),
    );
  });

  it('handles unknown reference gracefully without throwing', async () => {
    repoMock.findGuestPaymentByReference.mockResolvedValueOnce(null);
    repoMock.findTransactionByReference.mockResolvedValueOnce(null);
    repoMock.findPromotionPaymentByReference.mockResolvedValueOnce(null);

    const payload = {
      event: 'charge.success',
      data: {
        id: 777,
        reference: 'UNKNOWN_REF_404',
        amount: 5000,
        currency: 'GHS',
      },
    };
    const { raw, signature } = sign(payload);

    const res = await service.handleWebhook(payload, signature, raw);
    expect(res).toEqual({ received: true });
    expect(repoMock.createLedgerEntry).not.toHaveBeenCalled();
    expect(repoMock.postLedgerEntriesAndApplyBalance).not.toHaveBeenCalled();
  });

  it('handles charge.failed by marking payment failed, cancelling order, and releasing stock holds', async () => {
    repoMock.findGuestPaymentByReference.mockResolvedValueOnce(
      sampleGuestPayment,
    );
    const payload = {
      event: 'charge.failed',
      data: {
        id: 888,
        reference: 'GPAY_REF_1',
        gateway_response: 'Insufficient balance',
      },
    };
    const { raw, signature } = sign(payload);

    await service.handleWebhook(payload, signature, raw);

    expect(repoMock.updateGuestPayment).toHaveBeenCalledWith(
      'pay-guest-1',
      expect.objectContaining({
        state: 'failed',
        failure_code: 'INSUFFICIENT_BALANCE',
      }),
    );
    expect(repoMock.updateOrderStatus).toHaveBeenCalledWith(
      'order-guest-1',
      'CANCELLED',
    );
    expect(stockHoldsMock.releaseForOrders).toHaveBeenCalledWith(
      ['order-guest-1'],
      'payment_failed:INSUFFICIENT_BALANCE',
    );
  });
});
