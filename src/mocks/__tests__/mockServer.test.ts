import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CartItemReservation,
  IngredientId,
  ItemConfig,
  PricingBreakdown,
  StoredOrder,
} from '../../types/domain';
import {
  configurePriceEndpoint,
  SERVER_CLOCK_OFFSET_MS,
} from '../serverStore';

const BASE_URL = 'http://localhost';

const validToastConfig: ItemConfig = {
  bread: { toast: 1 },
  eggs: { scrambled: 2 },
  protein: { sausage: 1 },
  extras: {},
  sauce: { ketchup: 1 },
};

const validCroissantConfig: ItemConfig = {
  bread: { croissant: 1 },
  eggs: { omelette: 2 },
  protein: { bacon: 1 },
  extras: { cheese: 2 },
  sauce: { hollandaise: 1 },
};

async function apiJson<T>(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; data: T }> {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await response.json()) as T;
  return { status: response.status, data };
}

describe('MSW mock backend (serverStore + handlers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T03:00:00.000Z')); // 09:00:00 Asia/Dhaka
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs server clock 90 seconds ahead and includes serverTime in every response', async () => {
    const beforeMs = Date.now();
    const { status, data } = await apiJson<{
      serverTime: string;
      version: number;
      remainingStock: Record<IngredientId, number>;
      cartItems: CartItemReservation[];
    }>('/api/menu');

    expect(status).toBe(200);
    const serverMs = Date.parse(data.serverTime);
    expect(serverMs - beforeMs).toBe(SERVER_CLOCK_OFFSET_MS);
    expect(data.version).toBe(1);
    expect(data.cartItems).toEqual([]);
    expect(data.remainingStock.croissant).toBe(2);
  });

  it('seeds all 6 orders on initial start with prices computed at each order createdAt', async () => {
    const { status, data } = await apiJson<{
      orders: StoredOrder[];
      serverTime: string;
    }>('/api/orders');

    expect(status).toBe(200);
    expect(data.serverTime).toBeDefined();
    expect(data.orders).toHaveLength(6);

    const ord1001 = data.orders.find((o) => o.id === 'ORD-1001');
    expect(ord1001?.pricing.subtotalPoisha).toBe(38000);
    expect(ord1001?.pricing.appliedPromo?.id).toBe('C2');

    const ord1002 = data.orders.find((o) => o.id === 'ORD-1002');
    expect(ord1002?.pricing.subtotalPoisha).toBe(67950);
    expect(ord1002?.pricing.appliedPromo).toBeNull();

    const ord1006 = data.orders.find((o) => o.id === 'ORD-1006');
    expect(ord1006?.pricing.rejectedCoupons).toEqual([
      { code: 'MORNING15', reason: 'Valid only before 11:00 Asia/Dhaka' },
    ]);
  });

  it('POST /api/price supports deterministic latency/failure config and computes preview pricing', async () => {
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
    const okRes = await apiJson<{
      pricing: PricingBreakdown;
      serverTime: string;
    }>('/api/price', {
      method: 'POST',
      body: JSON.stringify({
        cartItems: [{ config: validToastConfig, quantity: 1 }],
        couponCode: 'MORNING15',
      }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.data.pricing.subtotalPoisha).toBe(38000);
    expect(okRes.data.pricing.appliedPromo).toEqual({
      id: 'C2',
      code: 'MORNING15',
      discountPoisha: 5700,
    });

    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 1 });
    const errRes = await apiJson<{ error: string; serverTime: string }>(
      '/api/price',
      {
        method: 'POST',
        body: JSON.stringify({ cartItems: [] }),
      },
    );
    expect(errRes.status).toBe(500);
    expect(errRes.data.serverTime).toBeDefined();
  });

  it('POST /api/cart/reserve deduplicates via idempotencyKey, locks stock for 5 minutes, and fails atomically', async () => {
    // Reserve 1 croissant item (uses 1 croissant, 2 eggs, 1 bacon, 2 cheese, 1 hollandaise)
    const first = await apiJson<{
      item: CartItemReservation;
      remainingStock: Record<IngredientId, number>;
      version: number;
      serverTime: string;
    }>('/api/cart/reserve', {
      method: 'POST',
      body: JSON.stringify({
        config: validCroissantConfig,
        quantity: 1,
        idempotencyKey: 'idem-1',
        expectedVersion: 1,
      }),
    });

    expect(first.status).toBe(201);
    expect(first.data.version).toBe(2);
    expect(first.data.remainingStock.croissant).toBe(1);
    expect(
      Date.parse(first.data.item.expiresAt) -
        Date.parse(first.data.item.reservedAt),
    ).toBe(300_000);

    // Retry with same idempotencyKey returns cached result even though version is now 2
    const retry = await apiJson<{
      item: CartItemReservation;
      version: number;
    }>('/api/cart/reserve', {
      method: 'POST',
      body: JSON.stringify({
        config: validCroissantConfig,
        quantity: 1,
        idempotencyKey: 'idem-1',
        expectedVersion: 1,
      }),
    });
    expect(retry.status).toBe(201);
    expect(retry.data.item.id).toBe(first.data.item.id);
    expect(retry.data.version).toBe(2);

    // Failed atomic reserve (qty 2 croissant needs 2, only 1 left) must not partially reserve anything
    const failed = await apiJson<{
      code: string;
      shortageMessage: string;
      remainingStock: Record<IngredientId, number>;
    }>('/api/cart/reserve', {
      method: 'POST',
      body: JSON.stringify({
        config: validCroissantConfig,
        quantity: 2,
        idempotencyKey: 'idem-fail',
        expectedVersion: 2,
      }),
    });
    expect(failed.status).toBe(422);
    expect(failed.data.code).toBe('INSUFFICIENT_STOCK');
    expect(failed.data.remainingStock.croissant).toBe(1);

    // Advance past 5-minute TTL -> reservation expires and stock returns to full
    vi.advanceTimersByTime(300_001);
    const afterExpiry = await apiJson<{
      cartItems: CartItemReservation[];
      remainingStock: Record<IngredientId, number>;
    }>('/api/menu');
    expect(afterExpiry.data.cartItems).toEqual([]);
    expect(afterExpiry.data.remainingStock.croissant).toBe(2);
  });

  it('enforces expectedVersion 409 Conflict, net-difference edit, expiration failure on edit, and delete release', async () => {
    const res1 = await apiJson<{ item: CartItemReservation; version: number }>(
      '/api/cart/reserve',
      {
        method: 'POST',
        body: JSON.stringify({
          config: validCroissantConfig,
          quantity: 1,
          idempotencyKey: 'idem-a',
          expectedVersion: 1,
        }),
      },
    );
    const itemId = res1.data.item.id;
    expect(res1.data.version).toBe(2);

    // Stale expectedVersion (multi-tab conflict) returns 409 with latest state
    const conflict = await apiJson<{
      code: string;
      version: number;
      cartItems: CartItemReservation[];
      remainingStock: Record<IngredientId, number>;
      serverTime: string;
    }>('/api/cart/reserve', {
      method: 'POST',
      body: JSON.stringify({
        config: validToastConfig,
        quantity: 1,
        idempotencyKey: 'idem-stale',
        expectedVersion: 1,
      }),
    });
    expect(conflict.status).toBe(409);
    expect(conflict.data.code).toBe('VERSION_CONFLICT');
    expect(conflict.data.version).toBe(2);
    expect(conflict.data.cartItems).toHaveLength(1);
    expect(conflict.data.remainingStock.croissant).toBe(1);

    // Net-difference edit: quantity 1 -> 2 croissants (total 2 <= stock 2, egg 8 <= 10, bacon 2 <= 3, cheese 4 <= 4)
    const editOk = await apiJson<{
      item: CartItemReservation;
      remainingStock: Record<IngredientId, number>;
      version: number;
    }>('/api/cart/edit', {
      method: 'POST',
      body: JSON.stringify({
        itemId,
        config: validCroissantConfig,
        quantity: 2,
        expectedVersion: 2,
      }),
    });
    expect(editOk.status).toBe(200);
    expect(editOk.data.version).toBe(3);
    expect(editOk.data.remainingStock.croissant).toBe(0);
    expect(editOk.data.remainingStock.cheese).toBe(0);

    // Delete releases stock
    const delRes = await apiJson<{
      removedItemId: string;
      remainingStock: Record<IngredientId, number>;
      version: number;
    }>(`/api/cart/${itemId}?expectedVersion=3`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data.version).toBe(4);
    expect(delRes.data.remainingStock.croissant).toBe(2);

    // Reserve again, expire it, then verify edit fails with 410 RESERVATION_EXPIRED
    const res2 = await apiJson<{ item: CartItemReservation; version: number }>(
      '/api/cart/reserve',
      {
        method: 'POST',
        body: JSON.stringify({
          config: validToastConfig,
          quantity: 1,
          idempotencyKey: 'idem-expire-edit',
          expectedVersion: 4,
        }),
      },
    );
    vi.advanceTimersByTime(300_001);
    const editExpired = await apiJson<{ code: string }>('/api/cart/edit', {
      method: 'POST',
      body: JSON.stringify({
        itemId: res2.data.item.id,
        config: validToastConfig,
        quantity: 2,
        expectedVersion: res2.data.version,
      }),
    });
    expect(editExpired.status).toBe(410);
    expect(editExpired.data.code).toBe('RESERVATION_EXPIRED');
  });

  it('POST /api/checkout is idempotent, converts reserved stock to sold stock, persists order, and survives reload', async () => {
    const reserveRes = await apiJson<{ version: number }>('/api/cart/reserve', {
      method: 'POST',
      body: JSON.stringify({
        config: validCroissantConfig,
        quantity: 1,
        idempotencyKey: 'idem-chk-reserve',
        expectedVersion: 1,
      }),
    });
    expect(reserveRes.status).toBe(201);

    const checkoutRes = await apiJson<{
      order: StoredOrder;
      cartItems: CartItemReservation[];
      remainingStock: Record<IngredientId, number>;
      version: number;
      serverTime: string;
    }>('/api/checkout', {
      method: 'POST',
      body: JSON.stringify({
        paymentMethod: 'card',
        couponCode: 'MORNING15',
        idempotencyKey: 'idem-checkout-1',
        expectedVersion: 2,
      }),
    });

    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.data.order.id).toBe('ORD-1007');
    expect(checkoutRes.data.order.pricing.appliedPromo?.id).toBe('C2');
    expect(checkoutRes.data.cartItems).toEqual([]);
    expect(checkoutRes.data.remainingStock.croissant).toBe(1);
    expect(checkoutRes.data.version).toBe(3);

    // Idempotent retry returns the same ORD-1007 without double-selling stock
    const retryCheckout = await apiJson<{
      order: StoredOrder;
      remainingStock: Record<IngredientId, number>;
    }>('/api/checkout', {
      method: 'POST',
      body: JSON.stringify({
        paymentMethod: 'card',
        couponCode: 'MORNING15',
        idempotencyKey: 'idem-checkout-1',
        expectedVersion: 2,
      }),
    });
    expect(retryCheckout.status).toBe(201);
    expect(retryCheckout.data.order.id).toBe('ORD-1007');

    // Menu and orders reflect persisted sold stock and 7 orders
    const menuAfter = await apiJson<{
      remainingStock: Record<IngredientId, number>;
    }>('/api/menu');
    expect(menuAfter.data.remainingStock.croissant).toBe(1);

    const ordersAfter = await apiJson<{ orders: StoredOrder[] }>('/api/orders');
    expect(ordersAfter.data.orders).toHaveLength(7);
  });
});
