import { readFileSync } from 'fs';
import { join } from 'path';

describe('T1.1 Guest Checkout SQL Migrations', () => {
  const upSql = readFileSync(
    join(__dirname, '../../prisma/migrations/20261207_guest_checkout.sql'),
    'utf8',
  );
  const downSql = readFileSync(
    join(__dirname, '../../prisma/sql/20261207_guest_checkout.down.sql'),
    'utf8',
  );

  it('up migration covers users, orders, payments, stock_holds, otp_challenges and required indexes', () => {
    expect(upSql).toContain('ALTER TABLE "users"');
    expect(upSql).toContain('ALTER COLUMN "email" DROP NOT NULL');
    expect(upSql).toContain('users_phone_e164_idx');
    expect(upSql).toContain('users_phone_e164_verified_key');
    expect(upSql).toContain('"phone_verified_at" IS NOT NULL');

    expect(upSql).toContain('ALTER TABLE "orders"');
    expect(upSql).toContain('ALTER COLUMN "buyer_id" DROP NOT NULL');
    expect(upSql).toContain('"contact_phone_e164"');
    expect(upSql).toContain('"wallet_phone_e164"');
    expect(upSql).toContain('"guest_token_hash"');
    expect(upSql).toContain('"idempotency_key"');
    expect(upSql).toContain('orders_contact_phone_e164_idx');
    expect(upSql).toContain('orders_guest_token_hash_idx');
    expect(upSql).toContain('orders_idempotency_key_key');

    expect(upSql).toContain('CREATE TABLE IF NOT EXISTS "payments"');
    expect(upSql).toContain('payments_provider_ref_key');
    expect(upSql).toContain('payments_provider_ref_idx');
    expect(upSql).toContain("'mtn', 'vod', 'atl'");
    expect(upSql).toContain(
      "'created', 'awaiting_approval', 'awaiting_otp', 'paid', 'failed', 'expired', 'cancelled'",
    );

    expect(upSql).toContain('CREATE TABLE IF NOT EXISTS "stock_holds"');
    expect(upSql).toContain('CREATE TABLE IF NOT EXISTS "otp_challenges"');
    expect(upSql).toContain("'claim', 'login', 'lookup', 'escrow_action'");
  });

  it('down migration cleanly reverses every new table, index, and column', () => {
    expect(downSql).toContain('DROP TABLE IF EXISTS "sms_delivery_logs"');
    expect(downSql).toContain('DROP TABLE IF EXISTS "otp_challenges"');
    expect(downSql).toContain('DROP TABLE IF EXISTS "stock_holds"');
    expect(downSql).toContain('DROP TABLE IF EXISTS "payments"');
    expect(downSql).toContain('DROP COLUMN IF EXISTS "contact_phone_e164"');
    expect(downSql).toContain('DROP COLUMN IF EXISTS "wallet_phone_e164"');
    expect(downSql).toContain('DROP COLUMN IF EXISTS "guest_token_hash"');
    expect(downSql).toContain('DROP COLUMN IF EXISTS "idempotency_key"');
    expect(downSql).toContain(
      'DROP INDEX IF EXISTS "users_phone_e164_verified_key"',
    );
    expect(downSql).toContain('DROP INDEX IF EXISTS "users_phone_e164_idx"');
    expect(downSql).toContain('DROP INDEX IF EXISTS "users_phone_e164_key"');
  });
});
