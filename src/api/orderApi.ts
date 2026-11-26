import {
  checkoutCart,
  editCartItem,
  getMenuSnapshot,
  getOrders,
  removeCartItem,
  reserveCartItem,
  type ServerResult,
} from '../mocks/serverStore';
import type {
  CartItemReservation,
  IngredientId,
  ItemConfig,
  MenuFixture,
  StoredOrder,
} from '../types/domain';

export interface MenuApiResponse {
  menu: MenuFixture;
  remainingStock: Record<IngredientId, number>;
  cartItems: CartItemReservation[];
  version: number;
  serverTime: string;
}

export interface CartMutationResponse {
  code?: string;
  error?: string;
  item?: CartItemReservation;
  cartItems?: CartItemReservation[];
  remainingStock?: Record<IngredientId, number>;
  version?: number;
  serverTime?: string;
  order?: StoredOrder;
}

function shouldFallbackInBrowser(): boolean {
  if (import.meta.env.VITEST) return false;
  return typeof navigator === 'undefined' || !navigator.serviceWorker?.controller;
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  localFallback?: () => ServerResult,
): Promise<{ status: number; ok: boolean; data: T }> {
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
    });
    const contentType = res.headers?.get?.('content-type') ?? '';
    if (!import.meta.env.VITEST && localFallback && !contentType.includes('application/json')) {
      const result = localFallback();
      return {
        status: result.status,
        ok: result.status >= 200 && result.status < 300,
        data: result.body as T,
      };
    }
    const data = (await res.json()) as T;
    return { status: res.status, ok: res.ok, data };
  } catch (err) {
    if (localFallback && shouldFallbackInBrowser()) {
      const result = localFallback();
      return {
        status: result.status,
        ok: result.status >= 200 && result.status < 300,
        data: result.body as T,
      };
    }
    throw err;
  }
}

export function fetchMenuSnapshot() {
  return requestJson<MenuApiResponse>('/api/menu', undefined, () =>
    getMenuSnapshot(),
  );
}

export function fetchOrdersList() {
  return requestJson<{ orders?: StoredOrder[]; serverTime?: string }>(
    '/api/orders',
    undefined,
    () => getOrders(),
  );
}

export function reserveCartItemApi(payload: {
  config: ItemConfig;
  quantity: number;
  idempotencyKey: string;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>(
    '/api/cart/reserve',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => reserveCartItem(payload),
  );
}

export function editCartItemApi(payload: {
  itemId: string;
  config: ItemConfig;
  quantity: number;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>(
    '/api/cart/edit',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => editCartItem(payload),
  );
}

export function removeCartItemApi(itemId: string, expectedVersion: number) {
  return requestJson<CartMutationResponse>(
    `/api/cart/${encodeURIComponent(itemId)}?expectedVersion=${expectedVersion}`,
    { method: 'DELETE' },
    () => removeCartItem({ itemId, expectedVersion }),
  );
}

export function checkoutApi(payload: {
  paymentMethod: 'card' | 'bkash' | 'cash';
  couponCode: string | null;
  idempotencyKey: string;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>(
    '/api/checkout',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => checkoutCart(payload),
  );
}
