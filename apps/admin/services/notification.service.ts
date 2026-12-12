import { VENDLY_API_BASE_URL, getVendlyHeaders, unwrap, vendlyFetch } from './config';
import type { AdminNotification, NotificationStats, BroadcastInput } from '@/types/operations';

export class VendlyNotificationService {
  private static headers() {
    return getVendlyHeaders();
  }

  static async list(
    params: {
      page?: number;
      limit?: number;
      type?: string;
      view?: 'inbox' | 'saved' | 'archived';
    } = {},
  ): Promise<{
    data: AdminNotification[];
    total: number;
  }> {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.type) q.set('type', params.type);
    if (params.view) q.set('view', params.view);

    const res = await vendlyFetch(
      `${VENDLY_API_BASE_URL}/admin/notifications${q.toString() ? `?${q}` : ''}`,
      { headers: this.headers(), cache: 'no-store' },
    );
    const body = await unwrap<
      | AdminNotification[]
      | { data?: AdminNotification[]; items?: AdminNotification[]; total?: number }
    >(res);
    if (Array.isArray(body)) return { data: body, total: body.length };
    const data = body.data || body.items || [];
    return { data, total: body.total ?? data.length };
  }

  static async stats(): Promise<NotificationStats> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/notifications/stats`, {
      headers: this.headers(),
      cache: 'no-store',
    });
    return unwrap<NotificationStats>(res);
  }

  static async broadcast(input: BroadcastInput): Promise<{ count: number }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/notifications/broadcast`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(input),
    });
    return unwrap<{ count: number }>(res);
  }

  static async update(
    id: string,
    input: { archived?: boolean; saved?: boolean; is_read?: boolean },
  ): Promise<AdminNotification> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/notifications/${id}`, {
      method: 'PATCH',
      headers: this.headers(),
      body: JSON.stringify(input),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = json?.message || json?.error || `Request failed (${res.status})`;
      throw new Error(Array.isArray(message) ? message.join(', ') : message);
    }
    return json as AdminNotification;
  }

  static async remove(id: string): Promise<{ deleted: boolean }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/notifications/${id}`, {
      method: 'DELETE',
      headers: this.headers(),
    });
    return unwrap<{ deleted: boolean }>(res);
  }

  static async markAllRead(): Promise<{ count: number }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/notifications/read-all`, {
      method: 'PATCH',
      headers: this.headers(),
    });
    return unwrap<{ count: number }>(res);
  }
}
