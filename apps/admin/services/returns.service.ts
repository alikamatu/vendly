import { VENDLY_API_BASE_URL, getVendlyHeaders, qs, unwrap, vendlyFetch } from './config';
import type { ReturnRequest, ReturnStatus } from '@/types/operations';

export interface ReturnListResponse {
  data: ReturnRequest[];
  total: number;
  page?: number;
  limit?: number;
  counts?: Record<string, number>;
}

export class VendlyReturnsService {
  private static headers() {
    return getVendlyHeaders();
  }

  static async list(params: Record<string, unknown> = {}): Promise<ReturnListResponse> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/returns${qs(params)}`, {
      headers: this.headers(),
      cache: 'no-store',
    });
    const raw = await unwrap<ReturnListResponse & { items?: ReturnRequest[] }>(res);
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.data)
        ? raw.data
        : Array.isArray(raw?.items)
          ? raw.items
          : [];
    return {
      data: list,
      total: typeof raw?.total === 'number' ? raw.total : list.length,
      page: raw?.page,
      limit: raw?.limit,
      counts: raw?.counts,
    };
  }

  static async getById(id: string): Promise<ReturnRequest> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/returns/${id}`, {
      headers: this.headers(),
      cache: 'no-store',
    });
    return unwrap<ReturnRequest>(res);
  }

  static async update(
    id: string,
    body: { status: ReturnStatus; admin_note?: string },
  ): Promise<ReturnRequest> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/returns/${id}`, {
      method: 'PATCH',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    return unwrap<ReturnRequest>(res);
  }

  static async refund(
    id: string,
    body: { amount?: number; reason?: string; admin_note?: string } = {},
  ): Promise<{ success: boolean; message?: string; returnRequest?: ReturnRequest }> {
    const res = await vendlyFetch(`${VENDLY_API_BASE_URL}/admin/returns/${id}/refund`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    return unwrap<{ success: boolean; message?: string; returnRequest?: ReturnRequest }>(res);
  }
}
