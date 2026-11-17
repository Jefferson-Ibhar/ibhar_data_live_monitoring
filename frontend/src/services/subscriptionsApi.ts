import type { CatalogProvider, ServiceSubscription, SubscriptionCatalog, SubscriptionsResponse } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
const KEY_STORAGE = 'ibhar_subscriptions_admin_key';

/** The admin key lives in sessionStorage only: it is forgotten when the tab is closed. */
export const adminKey = {
  get(): string {
    try {
      return sessionStorage.getItem(KEY_STORAGE) || '';
    } catch {
      return '';
    }
  },
  set(value: string) {
    try {
      sessionStorage.setItem(KEY_STORAGE, value);
    } catch {
      /* storage blocked: the key is simply not remembered */
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(KEY_STORAGE);
    } catch {
      /* ignore */
    }
  },
};

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string;
  code: string;
}

async function request<T>(path: string, method = 'GET', body?: unknown, key?: string): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${API_BASE_URL}/subscriptions${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { 'X-Admin-Key': key } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data: any = null;
    try {
      data = await response.json();
    } catch {
      /* non-JSON body */
    }
    return {
      ok: response.ok,
      status: response.status,
      data: response.ok ? (data as T) : null,
      error: data?.error || (response.ok ? '' : `Request failed (HTTP ${response.status})`),
      code: data?.code || '',
    };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach the backend', code: 'network' };
  }
}

export interface TestResult {
  success: boolean;
  error?: string;
  result?: {
    plan?: string;
    expires_at?: string;
    balance?: number;
    balance_unit?: string;
    seats_total?: number;
    seats_used?: number;
  };
}

export const subscriptionsApi = {
  catalog: () => request<{ success: boolean } & SubscriptionCatalog>('/catalog/'),
  list: (all = false) => request<SubscriptionsResponse>(all ? '/?all=1' : '/'),
  adminCheck: (key: string) => request<{ success: boolean; gated: boolean }>('/admin-check/', 'GET', undefined, key),
  create: (body: Record<string, unknown>, key: string) =>
    request<{ success: boolean; data: ServiceSubscription }>('/', 'POST', body, key),
  update: (slug: string, body: Record<string, unknown>, key: string) =>
    request<{ success: boolean; data: ServiceSubscription }>(`/${encodeURIComponent(slug)}/`, 'PATCH', body, key),
  remove: (slug: string, key: string) => request<{ success: boolean }>(`/${encodeURIComponent(slug)}/`, 'DELETE', undefined, key),
  test: (body: Record<string, unknown>, key: string) => request<TestResult>('/test/', 'POST', body, key),
};

export type { CatalogProvider };
