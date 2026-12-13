import { Prisma } from '@prisma/client';
import { PaymentsRepository } from './payments.repository';
import { PrismaService } from '../prisma/prisma.service';

interface LedgerRow {
  seller_id: string;
  reference: string;
  type: 'CREDIT' | 'DEBIT';
  source_type: string;
  amount: Prisma.Decimal;
  metadata?: Record<string, unknown>;
}

/**
 * Compute expected balance invariants directly from PaymentLedgerEntry rows.
 */
function summarizeLedger(rows: LedgerRow[]) {
  let netTotal = new Prisma.Decimal(0);
  let totalEarned = new Prisma.Decimal(0);
  let totalWithdrawn = new Prisma.Decimal(0);

  for (const row of rows) {
    const amt = new Prisma.Decimal(row.amount);
    const meta = row.metadata || {};
    const isBucketTransfer =
      row.source_type === 'ADJUSTMENT' &&
      (meta.action === 'escrow_release' || meta.action === 'release_pending');

    if (isBucketTransfer) {
      // Internal pending <-> available transfer leaves total (pending+available) and earned unchanged
      continue;
    }

    if (row.source_type === 'ORDER' && row.type === 'CREDIT') {
      netTotal = netTotal.add(amt);
      totalEarned = totalEarned.add(amt);
    } else if (row.source_type === 'FEE' && row.type === 'DEBIT') {
      netTotal = netTotal.sub(amt);
    } else if (row.source_type === 'FEE' && row.type === 'CREDIT') {
      netTotal = netTotal.add(amt);
    } else if (row.source_type === 'REFUND' && row.type === 'DEBIT') {
      netTotal = netTotal.sub(amt);
      totalEarned = totalEarned.sub(amt);
    } else if (row.source_type === 'PAYOUT' && row.type === 'DEBIT') {
      netTotal = netTotal.sub(amt);
      totalWithdrawn = totalWithdrawn.add(amt);
    } else if (row.source_type === 'ADJUSTMENT') {
      if (row.type === 'CREDIT') {
        netTotal = netTotal.add(amt);
        totalEarned = totalEarned.add(amt);
      } else {
        netTotal = netTotal.sub(amt);
      }
    }
  }

  return { netTotal, totalEarned, totalWithdrawn };
}

describe('PaymentsRepository atomic seller balance & ledger posting', () => {
  it('issues a single atomic INSERT ... ON CONFLICT DO UPDATE incrementing only changed columns', async () => {
    const capturedQueries: Array<{ sql: string; values: unknown[] }> = [];
    const mockPrisma = {
      $queryRaw: jest.fn(async (query: Prisma.Sql) => {
        capturedQueries.push({ sql: query.sql, values: query.values });
        return [
          {
            id: 'snap-1',
            seller_id: '00000000-0000-4000-8000-000000000001',
            available_balance: '0.00',
            pending_balance: '10.00',
            total_earned: '0.00',
            total_withdrawn: '0.00',
            currency: 'GHS',
            updated_at: new Date(),
          },
        ];
      }),
    };

    const repo = new PaymentsRepository(mockPrisma as unknown as PrismaService);
    const snap = await repo.upsertVendorBalanceSnapshot({
      sellerId: '00000000-0000-4000-8000-000000000001',
      pendingDelta: new Prisma.Decimal('10.00'),
    });

    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    const { sql } = capturedQueries[0];
    expect(sql).toContain('INSERT INTO vendor_balance_snapshots');
    expect(sql).toContain('ON CONFLICT (seller_id) DO UPDATE SET');
    expect(sql).toContain(
      'pending_balance = vendor_balance_snapshots.pending_balance +',
    );
    // Unchanged columns must NOT be overwritten in DO UPDATE SET
    const updatePart = sql.split('DO UPDATE SET')[1] || '';
    expect(updatePart).not.toContain('available_balance =');
    expect(updatePart).not.toContain('total_earned =');
    expect(updatePart).not.toContain('total_withdrawn =');
    expect(snap.pending_balance.toFixed(2)).toBe('10.00');
  });

  it('commits ledger entries and balance delta atomically and skips duplicate ledger references', async () => {
    const ledger = new Map<string, LedgerRow>();
    const snapshots = new Map<
      string,
      {
        id: string;
        seller_id: string;
        available_balance: Prisma.Decimal;
        pending_balance: Prisma.Decimal;
        total_earned: Prisma.Decimal;
        total_withdrawn: Prisma.Decimal;
      }
    >();

    const mockPrisma: any = {
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => {
        // Snapshot copies for rollback on failure
        const ledgerBackup = new Map(ledger);
        const snapBackup = new Map(
          [...snapshots.entries()].map(([k, v]) => [k, { ...v }]),
        );
        try {
          return await cb(mockPrisma);
        } catch (err) {
          ledger.clear();
          for (const [k, v] of ledgerBackup) ledger.set(k, v);
          snapshots.clear();
          for (const [k, v] of snapBackup) snapshots.set(k, v);
          throw err;
        }
      }),
      paymentLedgerEntry: {
        createMany: jest.fn(
          async ({
            data,
            skipDuplicates,
          }: {
            data: LedgerRow[];
            skipDuplicates?: boolean;
          }) => {
            let count = 0;
            for (const row of data) {
              if (skipDuplicates && ledger.has(row.reference)) continue;
              ledger.set(row.reference, {
                ...row,
                amount: new Prisma.Decimal(row.amount),
              });
              count += 1;
            }
            return { count };
          },
        ),
      },
      vendorBalanceSnapshot: {
        findUnique: jest.fn(
          async ({ where }: { where: { seller_id: string } }) =>
            snapshots.get(where.seller_id) ?? null,
        ),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const cur = snapshots.get(where.seller_id);
          if (!cur) {
            const created = {
              id: 'snap-1',
              seller_id: create.seller_id,
              available_balance: new Prisma.Decimal(create.available_balance),
              pending_balance: new Prisma.Decimal(create.pending_balance),
              total_earned: new Prisma.Decimal(create.total_earned),
              total_withdrawn: new Prisma.Decimal(create.total_withdrawn),
            };
            snapshots.set(where.seller_id, created);
            return { ...created };
          }
          if (update.available_balance?.increment) {
            cur.available_balance = cur.available_balance.add(
              update.available_balance.increment,
            );
          }
          if (update.pending_balance?.increment) {
            cur.pending_balance = cur.pending_balance.add(
              update.pending_balance.increment,
            );
          }
          if (update.total_earned?.increment) {
            cur.total_earned = cur.total_earned.add(
              update.total_earned.increment,
            );
          }
          if (update.total_withdrawn?.increment) {
            cur.total_withdrawn = cur.total_withdrawn.add(
              update.total_withdrawn.increment,
            );
          }
          return { ...cur };
        }),
      },
    };

    const repo = new PaymentsRepository(mockPrisma as PrismaService);
    const sellerId = 'seller-atomic-1';

    // Concurrent: 10 GH₵100 order credits (4% fee -> GH₵96 net), 5 duplicate replays,
    // 2 escrow releases, 1 GH₵50 withdrawal, and 1 GH₵100 pending refund.
    const ops: Array<Promise<unknown>> = [];
    for (let i = 1; i <= 10; i++) {
      const creditCall = () =>
        repo.postLedgerEntriesAndApplyBalance({
          entries: [
            {
              seller_id: sellerId,
              reference: `LEDGER_ORDER_CREDIT_ORD_${i}`,
              type: 'CREDIT',
              source_type: 'ORDER',
              amount: new Prisma.Decimal(100),
            },
            {
              seller_id: sellerId,
              reference: `LEDGER_FEE_ORD_${i}`,
              type: 'DEBIT',
              source_type: 'FEE',
              amount: new Prisma.Decimal(4),
            },
          ],
          balanceDelta: {
            sellerId,
            pendingDelta: new Prisma.Decimal(96),
            earnedDelta: new Prisma.Decimal(100),
          },
        });
      ops.push(creditCall());
      if (i <= 5) ops.push(creditCall()); // duplicate replays!
    }

    await Promise.all(ops);

    await Promise.all([
      // 2 escrow releases (pending -> available)
      repo.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            reference: 'LEDGER_ESCROW_RELEASE_TXN_1',
            type: 'CREDIT',
            source_type: 'ADJUSTMENT',
            amount: new Prisma.Decimal(96),
            metadata: { action: 'escrow_release', bucket_transfer: true },
          },
        ],
        balanceDelta: {
          sellerId,
          pendingDelta: new Prisma.Decimal(-96),
          availableDelta: new Prisma.Decimal(96),
        },
      }),
      repo.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            reference: 'LEDGER_ESCROW_RELEASE_TXN_2',
            type: 'CREDIT',
            source_type: 'ADJUSTMENT',
            amount: new Prisma.Decimal(96),
            metadata: { action: 'escrow_release', bucket_transfer: true },
          },
        ],
        balanceDelta: {
          sellerId,
          pendingDelta: new Prisma.Decimal(-96),
          availableDelta: new Prisma.Decimal(96),
        },
      }),
      // 1 payout withdrawal of GH₵50
      repo.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            reference: 'LEDGER_PAYOUT_PO_1',
            type: 'DEBIT',
            source_type: 'PAYOUT',
            amount: new Prisma.Decimal(50),
          },
        ],
        balanceDelta: {
          sellerId,
          availableDelta: new Prisma.Decimal(-50),
          withdrawnDelta: new Prisma.Decimal(50),
        },
      }),
      // 1 confirmed GH₵100 refund from pending escrow (GH₵4 fee reversal)
      repo.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            reference: 'LEDGER_REFUND_DEBIT_REF_1',
            type: 'DEBIT',
            source_type: 'REFUND',
            amount: new Prisma.Decimal(100),
          },
          {
            seller_id: sellerId,
            reference: 'LEDGER_REFUND_FEE_REVERSAL_REF_1',
            type: 'CREDIT',
            source_type: 'FEE',
            amount: new Prisma.Decimal(4),
          },
        ],
        balanceDelta: {
          sellerId,
          pendingDelta: new Prisma.Decimal(-96),
          earnedDelta: new Prisma.Decimal(-100),
        },
      }),
    ]);

    const snap = snapshots.get(sellerId)!;
    const summary = summarizeLedger([...ledger.values()]);

    expect(snap.pending_balance.add(snap.available_balance).toFixed(2)).toBe(
      summary.netTotal.toFixed(2),
    );
    expect(snap.total_earned.toFixed(2)).toBe(summary.totalEarned.toFixed(2));
    expect(snap.total_withdrawn.toFixed(2)).toBe(
      summary.totalWithdrawn.toFixed(2),
    );
    // Exact numbers: 10*96 - 192 released - 96 refunded = 672 pending; 192 - 50 withdrawn = 142 available
    expect(snap.pending_balance.toFixed(2)).toBe('672.00');
    expect(snap.available_balance.toFixed(2)).toBe('142.00');
    expect(snap.total_earned.toFixed(2)).toBe('900.00');
    expect(snap.total_withdrawn.toFixed(2)).toBe('50.00');
  });
});

const runLive = process.env.RUN_LIVE_BALANCE_DB_TEST === '1';

(runLive ? describe : describe.skip)(
  'Live PostgreSQL concurrent seller balance verification',
  () => {
    let prisma: PrismaService;
    let repo: PaymentsRepository;
    const createdUserIds: string[] = [];
    const createdSellerIds: string[] = [];

    beforeAll(async () => {
      // Load apps/api/.env for DATABASE_URL
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('dotenv').config();
      prisma = new PrismaService();
      await prisma.$connect();
      repo = new PaymentsRepository(prisma);
    }, 30_000);

    afterAll(async () => {
      try {
        if (createdSellerIds.length > 0) {
          await prisma.paymentLedgerEntry.deleteMany({
            where: { seller_id: { in: createdSellerIds } },
          });
          await prisma.vendorBalanceSnapshot.deleteMany({
            where: { seller_id: { in: createdSellerIds } },
          });
          await prisma.sellerProfile.deleteMany({
            where: { id: { in: createdSellerIds } },
          });
        }
        if (createdUserIds.length > 0) {
          await prisma.user.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
      } finally {
        await prisma.onModuleDestroy();
      }
    }, 30_000);

    async function createTempSeller(tag: string) {
      const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const user = await prisma.user.create({
        data: {
          email: `balance_test_${tag}_${suffix}@verndly-test.invalid`,
          password_hash: 'test_only_not_for_login',
          full_name: `Balance Test ${tag}`,
          school: 'Test',
          role: 'SELLER',
        },
      });
      createdUserIds.push(user.id);
      const seller = await prisma.sellerProfile.create({
        data: {
          user_id: user.id,
          store_name: `Balance Test Store ${suffix}`,
          store_link: `balance-test-${tag}-${suffix}`,
        },
      });
      createdSellerIds.push(seller.id);
      return seller.id;
    }

    it('accumulates 10 concurrent GH₵10 pending credits to exactly GH₵100 across 3 runs (including first-snapshot creation)', async () => {
      for (let run = 1; run <= 3; run++) {
        const sellerId = await createTempSeller(`run${run}`);

        // Run 1 starts with NO snapshot row at all; Runs 2-3 initialize at zero first
        if (run > 1) {
          await repo.upsertVendorBalanceSnapshot({
            sellerId,
            pendingDelta: new Prisma.Decimal(0),
          });
        }

        await Promise.all(
          Array.from({ length: 10 }, () =>
            repo.upsertVendorBalanceSnapshot({
              sellerId,
              pendingDelta: new Prisma.Decimal(10),
            }),
          ),
        );

        const snap = await repo.findVendorBalanceSnapshot(sellerId);
        expect(snap).not.toBeNull();
        expect(Number(snap!.pending_balance)).toBe(100);
        expect(Number(snap!.available_balance)).toBe(0);
      }
    }, 45_000);

    it('maintains exact ledger-to-snapshot equality after concurrent credits, escrow releases, withdrawals, refunds, and duplicate replays', async () => {
      const sellerId = await createTempSeller('mixed');
      const runTag = `LIVE_${Date.now()}`;

      // 1. Fire 10 concurrent order credits (GH₵100 gross, GH₵4 fee, GH₵96 net) + 5 duplicate replays
      // Starting from NO snapshot row!
      const creditTasks: Array<Promise<unknown>> = [];
      for (let i = 1; i <= 10; i++) {
        const postOrder = () =>
          repo.postLedgerEntriesAndApplyBalance({
            entries: [
              {
                seller_id: sellerId,
                reference: `LEDGER_ORDER_CREDIT_${runTag}_${i}`,
                type: 'CREDIT',
                source_type: 'ORDER',
                amount: new Prisma.Decimal(100),
              },
              {
                seller_id: sellerId,
                reference: `LEDGER_FEE_${runTag}_${i}`,
                type: 'DEBIT',
                source_type: 'FEE',
                amount: new Prisma.Decimal(4),
              },
            ],
            balanceDelta: {
              sellerId,
              pendingDelta: new Prisma.Decimal(96),
              earnedDelta: new Prisma.Decimal(100),
            },
          });
        creditTasks.push(postOrder());
        if (i <= 5) creditTasks.push(postOrder());
      }
      await Promise.all(creditTasks);

      // 2. Concurrent escrow releases (3 × GH₵96), withdrawals (2 × GH₵50 + duplicate), and refunds (2 × GH₵100 + duplicate)
      await Promise.all([
        ...[1, 2, 3].map((i) =>
          repo.postLedgerEntriesAndApplyBalance({
            entries: [
              {
                seller_id: sellerId,
                reference: `LEDGER_ESCROW_RELEASE_${runTag}_${i}`,
                type: 'CREDIT',
                source_type: 'ADJUSTMENT',
                amount: new Prisma.Decimal(96),
                metadata: { action: 'escrow_release', bucket_transfer: true },
              },
            ],
            balanceDelta: {
              sellerId,
              pendingDelta: new Prisma.Decimal(-96),
              availableDelta: new Prisma.Decimal(96),
            },
          }),
        ),
        ...[1, 2, 1].map((i) =>
          repo.postLedgerEntriesAndApplyBalance({
            entries: [
              {
                seller_id: sellerId,
                reference: `LEDGER_PAYOUT_${runTag}_${i}`,
                type: 'DEBIT',
                source_type: 'PAYOUT',
                amount: new Prisma.Decimal(50),
              },
            ],
            balanceDelta: {
              sellerId,
              availableDelta: new Prisma.Decimal(-50),
              withdrawnDelta: new Prisma.Decimal(50),
            },
          }),
        ),
        ...[1, 2, 1].map((i) =>
          repo.postLedgerEntriesAndApplyBalance({
            entries: [
              {
                seller_id: sellerId,
                reference: `LEDGER_REFUND_DEBIT_${runTag}_${i}`,
                type: 'DEBIT',
                source_type: 'REFUND',
                amount: new Prisma.Decimal(100),
              },
              {
                seller_id: sellerId,
                reference: `LEDGER_REFUND_FEE_REVERSAL_${runTag}_${i}`,
                type: 'CREDIT',
                source_type: 'FEE',
                amount: new Prisma.Decimal(4),
              },
            ],
            balanceDelta: {
              sellerId,
              pendingDelta: new Prisma.Decimal(-96),
              earnedDelta: new Prisma.Decimal(-100),
            },
          }),
        ),
      ]);

      const snap = await repo.findVendorBalanceSnapshot(sellerId);
      const ledgerRows = await prisma.paymentLedgerEntry.findMany({
        where: { seller_id: sellerId },
      });

      const summary = summarizeLedger(
        ledgerRows.map((r) => ({
          seller_id: r.seller_id,
          reference: r.reference,
          type: r.type,
          source_type: r.source_type,
          amount: new Prisma.Decimal(r.amount),
          metadata: (r.metadata || {}) as Record<string, unknown>,
        })),
      );

      expect(snap).not.toBeNull();
      expect(
        snap!.pending_balance.add(snap!.available_balance).toFixed(2),
      ).toBe(summary.netTotal.toFixed(2));
      expect(snap!.total_earned.toFixed(2)).toBe(
        summary.totalEarned.toFixed(2),
      );
      expect(snap!.total_withdrawn.toFixed(2)).toBe(
        summary.totalWithdrawn.toFixed(2),
      );
      // 10*96 - 3*96 released - 2*96 refunded = 480 pending; 3*96 - 2*50 withdrawn = 188 available
      expect(snap!.pending_balance.toFixed(2)).toBe('480.00');
      expect(snap!.available_balance.toFixed(2)).toBe('188.00');
      expect(snap!.total_earned.toFixed(2)).toBe('800.00');
      expect(snap!.total_withdrawn.toFixed(2)).toBe('100.00');
    }, 45_000);
  },
);
