import type { ConnectionOptions } from 'bullmq';

export const PAYMENT_NOTIFICATIONS_QUEUE = 'payment-notifications';

export type PaymentNotificationJobType =
  | 'ORDER_EMAILS'
  | 'ORDER_REALTIME_AND_ALERTS'
  | 'LOW_STOCK_ALERTS'
  | 'GUEST_RECEIPT_SMS';

export interface PaymentNotificationOutboxDescriptor {
  id?: string;
  job_type: PaymentNotificationJobType;
  dedupe_key: string;
  payload: Record<string, any>;
}

export interface PaymentNotificationJobData {
  outboxId?: string;
  jobType: PaymentNotificationJobType;
  dedupeKey: string;
  payload: Record<string, any>;
}

/**
 * Parses a Redis URL (Render Key Value `redis://` or `rediss://`) into
 * BullMQ/ioredis ConnectionOptions with BullMQ-required `maxRetriesPerRequest: null`.
 */
export function parseBullMqRedisConnection(
  rawUrl = process.env.REDIS_URL,
): ConnectionOptions | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const dbSegment = parsed.pathname?.replace(/^\//, '');
    const db =
      dbSegment && /^\d+$/.test(dbSegment) ? Number(dbSegment) : undefined;

    const options: ConnectionOptions = {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username
        ? { username: decodeURIComponent(parsed.username) }
        : {}),
      ...(parsed.password
        ? { password: decodeURIComponent(parsed.password) }
        : {}),
      ...(db !== undefined ? { db } : {}),
      ...(parsed.protocol === 'rediss:'
        ? { tls: { rejectUnauthorized: false } }
        : {}),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
    return options;
  } catch {
    return null;
  }
}
