const CONFIGURED_API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:1000';

/**
 * Resolves the API base URL. When running locally on a LAN IP (e.g. testing
 * `http://192.168.x.x:3000` from a phone) while `NEXT_PUBLIC_API_URL` is set
 * to `http://localhost:1000`, swaps `localhost` for the active LAN hostname.
 */
export function resolveApiUrl(): string {
  if (typeof window === 'undefined') return CONFIGURED_API_URL;
  try {
    const parsed = new URL(CONFIGURED_API_URL);
    const isConfiguredLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    const pageHost = window.location.hostname;
    const isPageLocal = pageHost === 'localhost' || pageHost === '127.0.0.1';
    if (isConfiguredLocal && pageHost && !isPageLocal) {
      parsed.hostname = pageHost;
      return parsed.toString().replace(/\/$/, '');
    }
  } catch {
    // Fall back to configured URL
  }
  return CONFIGURED_API_URL;
}

export const API_URL = CONFIGURED_API_URL;

/**
 * Translates HTTP / network failures into messages a non-technical user can
 * act on. The API now returns human-language messages for known cases (via
 * class-validator + service-level wording), so usually we just surface
 * `errorData.message`. This function handles the noisier edges: network
 * outages, 5xx, rate limiting, and anything that didn't come back as JSON.
 */
async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let errorData: any = {};
    try {
      errorData = await response.json();
    } catch {
      // Body wasn't JSON — keep going with empty.
    }
    const raw = Array.isArray(errorData.message) ? errorData.message.join(' ') : errorData.message;

    const msg = raw && typeof raw === 'string' ? raw : friendlyStatusMessage(response.status);
    const err = new Error(msg) as Error & { status?: number; code?: string; retryable?: boolean };
    err.status = response.status;
    if (typeof errorData.code === 'string') {
      err.code = errorData.code;
    }
    if (typeof errorData.retryable === 'boolean') {
      err.retryable = errorData.retryable;
    }
    throw err;
  }
  const json = await response.json();
  return json && typeof json === 'object' && 'data' in json ? json.data : json;
}

function friendlyStatusMessage(status: number): string {
  if (status === 0) return "Can't reach the server — check your internet connection.";
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "We couldn't find what you were looking for.";
  if (status === 408 || status === 504) return 'The request took too long. Try again.';
  if (status === 409) return 'That action conflicts with something already on file.';
  if (status === 413) return 'That file is too large to upload.';
  if (status === 429) return "You're going a bit fast — try again in a minute.";
  if (status >= 500) return 'Our server hit a snag. Please try again in a moment.';
  return 'Something went wrong. Please try again.';
}

/**
 * Non-secret marker exposed by AuthContext when the user is authenticated via
 * the HttpOnly `verndly_session` cookie (so legacy components checking `if (token)`
 * continue working without exposing any JWT to JS or localStorage).
 */
export const COOKIE_SESSION_SENTINEL = 'cookie-session';

type RequestOpts = {
  token?: string;
  cache?: RequestCache;
  raw?: boolean;
  headers?: Record<string, string>;
};

function getAuthHeader(token?: string): Record<string, string> {
  if (!token || token === COOKIE_SESSION_SENTINEL) return {};
  return { Authorization: `Bearer ${token}` };
}

function isFormData(body: unknown): body is FormData {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  opts?: RequestOpts,
): Promise<{ data: T }> {
  const form = isFormData(body);
  const jsonMethod = method === 'POST' || method === 'PUT' || method === 'PATCH';
  const response = await fetch(`${resolveApiUrl()}${url}`, {
    ...(method === 'GET' ? {} : { method }),
    credentials: 'include',
    headers: {
      ...(jsonMethod && !form ? { 'Content-Type': 'application/json' } : {}),
      ...getAuthHeader(opts?.token),
      ...(opts?.headers ?? {}),
    },
    ...(jsonMethod ? { body: form ? body : body ? JSON.stringify(body) : undefined } : {}),
    ...(opts?.cache ? { cache: opts.cache } : {}),
  });

  if (opts?.raw && response.ok) {
    return { data: (await response.json()) as T };
  }
  return { data: await handleResponse<T>(response) };
}

export const api = {
  get: async <T>(url: string, opts?: RequestOpts) => request<T>('GET', url, undefined, opts),

  post: async <T>(url: string, body?: any, opts?: RequestOpts) =>
    request<T>('POST', url, body, opts),

  put: async <T>(url: string, body?: any, opts?: RequestOpts) => request<T>('PUT', url, body, opts),

  patch: async <T>(url: string, body?: any, opts?: RequestOpts) =>
    request<T>('PATCH', url, body, opts),

  delete: async <T>(url: string, opts?: RequestOpts) => request<T>('DELETE', url, undefined, opts),
};
