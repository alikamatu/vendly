import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminReturnService } from './admin-return.service';

function makeReturnRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ret-1',
    order_id: 'ord-000001',
    buyer_id: 'buyer-1',
    reason: 'DAMAGED',
    description: 'Item arrived with a cracked screen',
    photo_urls: ['https://cdn.example.com/photo1.jpg'],
    status: 'PENDING',
    seller_response: null,
    admin_notes: null,
    refund_amount: null,
    refund_ref: null,
    refunded_at: null,
    created_at: new Date('2026-12-10T10:00:00Z'),
    updated_at: new Date('2026-12-10T10:00:00Z'),
    buyer: {
      id: 'buyer-1',
      full_name: 'Ama Mensah',
      email: 'ama@example.com',
      phone_e164: '+233241234567',
    },
    order: {
      id: 'ord-000001',
      status: 'DELIVERED',
      total_amount: 350,
      customer_name: 'Ama Mensah',
      customer_phone: '0241234567',
      contact_phone_e164: '+233241234567',
      delivery_location: 'East Legon, Accra',
      delivered_at: new Date('2026-12-09T10:00:00Z'),
      escrow_hold_until: new Date('2026-12-12T10:00:00Z'),
      created_at: new Date('2026-12-08T10:00:00Z'),
      transaction: {
        id: 'txn-1',
        reference: 'PAY_123',
        amount: 350,
        status: 'SUCCESS',
        provider: 'PAYSTACK',
        payout: null,
      },
      items: [
        {
          id: 'item-1',
          quantity: 1,
          price: 350,
          product: {
            id: 'prod-1',
            title: 'Smart Watch',
            image_urls: [],
            seller: {
              id: 'seller-1',
              user_id: 'seller-user-1',
              store_name: 'Accra Tech',
              store_link: 'accra-tech',
            },
          },
        },
      ],
    },
    ...overrides,
  };
}

describe('AdminReturnService', () => {
  const actor = {
    id: 'admin-1',
    role: 'ADMIN' as const,
    ip: '127.0.0.1',
    userAgent: 'jest',
  };

  it('lists return requests including guest disputes with status counts and serialized fields', async () => {
    const guestRow = makeReturnRow({
      id: 'ret-guest',
      buyer_id: null,
      buyer: null,
      status: 'ESCALATED',
      order: {
        ...makeReturnRow().order,
        customer_name: 'Kojo Guest',
        customer_phone: '0551112222',
      },
    });

    const mockPrisma = {
      returnRequest: {
        findMany: jest.fn().mockResolvedValue([makeReturnRow(), guestRow]),
        count: jest.fn().mockResolvedValue(2),
        groupBy: jest.fn().mockResolvedValue([
          { status: 'PENDING', _count: { status: 1 } },
          { status: 'ESCALATED', _count: { status: 1 } },
        ]),
      },
    };

    const service = new AdminReturnService(
      mockPrisma as never,
      { record: jest.fn() } as never,
      { create: jest.fn() } as never,
      { refundTransaction: jest.fn() } as never,
    );

    const res = await service.list({});

    expect(res.total).toBe(2);
    expect(res.counts).toMatchObject({ ALL: 2, PENDING: 1, ESCALATED: 1 });
    expect(res.data[0]).toMatchObject({
      id: 'ret-1',
      details: 'Item arrived with a cracked screen',
      images: ['https://cdn.example.com/photo1.jpg'],
      is_guest: false,
      seller: { store_name: 'Accra Tech' },
    });
    expect(res.data[1]).toMatchObject({
      id: 'ret-guest',
      is_guest: true,
      user: { full_name: 'Kojo Guest', email: '0551112222' },
    });
  });

  it('updates return status, records audit log, and notifies buyer and seller', async () => {
    const updatedRow = makeReturnRow({
      status: 'APPROVED',
      admin_notes: 'Verified cracked screen in photo evidence',
    });

    const auditRecord = jest.fn().mockResolvedValue(undefined);
    const notifyCreate = jest.fn().mockResolvedValue(undefined);

    const mockPrisma = {
      returnRequest: {
        findUnique: jest.fn().mockResolvedValue(makeReturnRow()),
        update: jest.fn().mockResolvedValue(updatedRow),
      },
    };

    const service = new AdminReturnService(
      mockPrisma as never,
      { record: auditRecord } as never,
      { create: notifyCreate } as never,
      { refundTransaction: jest.fn() } as never,
    );

    const res = await service.updateStatus(
      'ret-1',
      {
        status: 'APPROVED',
        admin_note: 'Verified cracked screen in photo evidence',
      },
      actor,
    );

    expect(res.status).toBe('APPROVED');
    expect(res.admin_note).toBe('Verified cracked screen in photo evidence');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'return.status_update',
        entityId: 'ret-1',
      }),
    );
    expect(notifyCreate).toHaveBeenCalledTimes(2);
  });

  it('executes Paystack/ledger refund and marks dispute REFUNDED', async () => {
    const refundTransaction = jest.fn().mockResolvedValue({ success: true });
    const refundedRow = makeReturnRow({
      status: 'REFUNDED',
      admin_notes: 'Dispute resolved in favor of buyer',
      refund_amount: 350,
      refund_ref: 'REF_123',
      refunded_at: new Date('2026-12-10T12:00:00Z'),
    });

    const mockPrisma = {
      returnRequest: {
        findUnique: jest.fn().mockResolvedValue(makeReturnRow()),
        update: jest.fn().mockResolvedValue(refundedRow),
      },
    };

    const service = new AdminReturnService(
      mockPrisma as never,
      { record: jest.fn() } as never,
      { create: jest.fn() } as never,
      { refundTransaction } as never,
    );

    const res = await service.refund(
      'ret-1',
      { admin_note: 'Dispute resolved in favor of buyer' },
      actor,
    );

    expect(refundTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'ord-000001',
        reason: 'Dispute resolved in favor of buyer',
        actor,
      }),
    );
    expect(res.success).toBe(true);
    expect(res.returnRequest.status).toBe('REFUNDED');
  });

  it('keeps dispute unresolved when refund is pending provider confirmation and propagates provider rejections', async () => {
    const pendingRefund = {
      success: false,
      status: 'PROCESSING',
      pendingReconciliation: true,
      message: 'Awaiting Paystack settlement confirmation',
      refund: { reference: 'REF_PENDING_1', amount: 350, status: 'PROCESSING' },
    };
    const refundTransaction = jest
      .fn()
      .mockResolvedValueOnce(pendingRefund)
      .mockRejectedValueOnce(new BadRequestException('Refund rejected'));

    const approvedRow = makeReturnRow({
      status: 'APPROVED',
      admin_notes: 'Approved, waiting for Paystack',
      refund_ref: 'REF_PENDING_1',
      refund_amount: 350,
    });

    const mockPrisma = {
      returnRequest: {
        findUnique: jest.fn().mockResolvedValue(makeReturnRow()),
        update: jest.fn().mockResolvedValue(approvedRow),
      },
    };

    const service = new AdminReturnService(
      mockPrisma as never,
      { record: jest.fn() } as never,
      { create: jest.fn() } as never,
      { refundTransaction } as never,
    );

    const pendingRes = await service.refund(
      'ret-1',
      { admin_note: 'Approved, waiting for Paystack' },
      actor,
    );

    expect(pendingRes.success).toBe(false);
    expect(pendingRes.pendingReconciliation).toBe(true);
    expect(pendingRes.returnRequest.status).toBe('APPROVED');
    expect(mockPrisma.returnRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'APPROVED' }),
      }),
    );

    await expect(
      service.refund('ret-1', { admin_note: 'Retry' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.returnRequest.update).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid status updates and double refunds', async () => {
    const mockPrisma = {
      returnRequest: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(makeReturnRow({ status: 'REFUNDED' })),
      },
    };

    const service = new AdminReturnService(
      mockPrisma as never,
      { record: jest.fn() } as never,
      { create: jest.fn() } as never,
      { refundTransaction: jest.fn() } as never,
    );

    await expect(
      service.updateStatus('ret-1', { status: 'INVALID' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(service.getById('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    await expect(service.refund('ret-1', {}, actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
