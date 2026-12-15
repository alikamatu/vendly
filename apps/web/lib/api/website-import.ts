import { API_URL, COOKIE_SESSION_SENTINEL, api } from './index';
import type {
  WhatsAppCommitItemInput,
  WhatsAppCommitResult,
  WhatsAppPreviewItem,
} from './whatsapp-import';

export type WebsiteImportMode = 'auto' | 'single' | 'catalog';

export interface WebsitePreviewResponse {
  source: 'shopify' | 'woocommerce' | 'html' | 'verndly_ai';
  siteUrl: string;
  items: WhatsAppPreviewItem[];
  warnings: string[];
}

export interface WebsiteProductSyncItemResult {
  productId: string;
  title: string;
  sourceUrl: string;
  ok: boolean;
  changed: boolean;
  changes?: {
    price?: { from: number; to: number };
    original_price?: { from: number | null; to: number | null };
    quantity?: { from: number; to: number };
    markedOutOfStock?: boolean;
    restocked?: boolean;
    title?: boolean;
    description?: boolean;
  };
  error?: string;
  syncedAt: string;
}

export interface WebsiteStoreSyncResult {
  synced: number;
  updated: number;
  unchanged: number;
  markedOutOfStock: number;
  restocked: number;
  pricesUpdated: number;
  failed: number;
  newProductsCount: number;
  newProductSamples: string[];
  siteUrl: string | null;
  syncedAt: string;
  items: WebsiteProductSyncItemResult[];
}

export interface WebsiteSyncStatusResponse {
  linkedCount: number;
  sourceWebsiteUrl: string | null;
  lastWebsiteSyncAt: string | null;
}

export const websiteImportApi = {
  async preview(
    token: string,
    url: string,
    mode: WebsiteImportMode = 'auto',
  ): Promise<WebsitePreviewResponse> {
    const res = await api.post<WebsitePreviewResponse>(
      '/products/website-import/preview',
      { url, mode },
      { token },
    );
    return res.data;
  },

  async fetchProxiedImageBlob(token: string, imageUrl: string): Promise<Blob> {
    const endpoint = `${API_URL}/products/website-import/image-proxy?url=${encodeURIComponent(imageUrl)}`;
    const res = await fetch(endpoint, {
      credentials: 'include',
      headers:
        token && token !== COOKIE_SESSION_SENTINEL ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Image proxy returned ${res.status}`);
    }
    return res.blob();
  },

  async commit(
    token: string,
    items: WhatsAppCommitItemInput[],
    meta?: { siteUrl?: string; source?: string },
  ): Promise<WhatsAppCommitResult> {
    const res = await api.post<WhatsAppCommitResult>(
      '/products/website-import/commit',
      { items, siteUrl: meta?.siteUrl, source: meta?.source },
      { token },
    );
    return res.data;
  },

  async getSyncStatus(token: string): Promise<WebsiteSyncStatusResponse> {
    const res = await api.get<WebsiteSyncStatusResponse>('/products/website-import/sync-status', {
      token,
    });
    return res.data;
  },

  async syncProduct(
    token: string,
    productId: string,
    opts?: { syncDetails?: boolean; sourceUrl?: string },
  ): Promise<WebsiteProductSyncItemResult> {
    const res = await api.post<WebsiteProductSyncItemResult>(
      `/products/website-import/sync/${productId}`,
      { syncDetails: Boolean(opts?.syncDetails), sourceUrl: opts?.sourceUrl },
      { token },
    );
    return res.data;
  },

  async syncAll(
    token: string,
    opts?: { syncDetails?: boolean; siteUrl?: string },
  ): Promise<WebsiteStoreSyncResult> {
    const res = await api.post<WebsiteStoreSyncResult>(
      '/products/website-import/sync-all',
      { syncDetails: Boolean(opts?.syncDetails), siteUrl: opts?.siteUrl },
      { token },
    );
    return res.data;
  },
};
