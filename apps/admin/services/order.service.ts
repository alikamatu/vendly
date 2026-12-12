import { VENDLY_API_BASE_URL, getVendlyHeaders, qs, unwrap, vendlyFetch } from './config';
import type {
  VendlyOrder,
  OrderStatus,
  OrderListParams,
  OrderStatsSummary,
} from '@/types/operations';

export interface OrderListResponse {
  data: VendlyOrder[];
  total: number;
  page: number;
  limit: number;
}

export class VendlyOrderService {
  private static headers() {
    return getVendlyHeaders();
  }

  static async list(params: OrderListParams = {}): Promise<OrderListResponse> {
    const res = await vendlyFetch(
      `${VENDLY_API_BASE_URL}/admin/orders${qs(params as Record<string, unknown>)}`,
      {
        headers: this.headers(),
        cache: 'no-store',
      },
    );
    return unwrap<OrderListResponse>(res);
  }

  static async setStatus(id: string, status: OrderStatus, reason?: string): Promise<VendlyOrder> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/orders/${id}/status`, {
      method: 'PATCH',
      headers: this.headers(),
      body: JSON.stringify({ status, reason }),
    });
    return unwrap<VendlyOrder>(res);
  }

  static async summary(): Promise<OrderStatsSummary> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/orders/stats/summary`, {
      headers: this.headers(),
      cache: 'no-store',
    });
    return unwrap<OrderStatsSummary>(res);
  }

  static async refund(
    id: string,
    body: {
      amount?: number;
      reason?: string;
      customer_note?: string;
      merchant_note?: string;
    } = {},
  ): Promise<{ success: boolean; message?: string }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/orders/${id}/refund`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    return unwrap<{ success: boolean; message?: string }>(res);
  }

  static async releaseEscrow(
    id: string,
    reason?: string,
  ): Promise<{ id: string; status: string; message?: string }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/orders/${id}/release-escrow`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ reason }),
    });
    return unwrap<{ id: string; status: string; message?: string }>(res);
  }

  static async extendHold(
    id: string,
    days = 3,
    reason?: string,
  ): Promise<{ id: string; escrow_hold_until: string; message?: string }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/orders/${id}/extend-hold`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ days, reason }),
    });
    return unwrap<{ id: string; escrow_hold_until: string; message?: string }>(res);
  }
}
