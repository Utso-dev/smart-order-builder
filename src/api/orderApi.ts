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

async function requestJson<T>(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; ok: boolean; data: T }> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json()) as T;
  return { status: res.status, ok: res.ok, data };
}

export function fetchMenuSnapshot() {
  return requestJson<MenuApiResponse>('/api/menu');
}

export function fetchOrdersList() {
  return requestJson<{ orders?: StoredOrder[]; serverTime?: string }>(
    '/api/orders',
  );
}

export function reserveCartItemApi(payload: {
  config: ItemConfig;
  quantity: number;
  idempotencyKey: string;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>('/api/cart/reserve', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function editCartItemApi(payload: {
  itemId: string;
  config: ItemConfig;
  quantity: number;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>('/api/cart/edit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function removeCartItemApi(itemId: string, expectedVersion: number) {
  return requestJson<CartMutationResponse>(
    `/api/cart/${encodeURIComponent(itemId)}?expectedVersion=${expectedVersion}`,
    { method: 'DELETE' },
  );
}

export function checkoutApi(payload: {
  paymentMethod: 'card' | 'bkash' | 'cash';
  couponCode: string | null;
  idempotencyKey: string;
  expectedVersion: number;
}) {
  return requestJson<CartMutationResponse>('/api/checkout', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
