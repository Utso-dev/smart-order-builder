import { delay, HttpResponse, http, type RequestHandler } from 'msw';
import type { ItemConfig } from '../types/domain';
import {
  checkoutCart,
  editCartItem,
  getMenuSnapshot,
  getOrders,
  getPriceSimulationConfig,
  getServerTimeIso,
  previewPrice,
  removeCartItem,
  reserveCartItem,
} from './serverStore';

export const handlers: RequestHandler[] = [
  http.get('*/api/menu', () => {
    const result = getMenuSnapshot();
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.post('*/api/price', async ({ request }) => {
    const sim = getPriceSimulationConfig();
    const rand = sim.randomFn ?? Math.random;

    const span = Math.max(0, sim.maxLatencyMs - sim.minLatencyMs);
    const waitMs = sim.minLatencyMs + Math.floor(rand() * span);
    if (waitMs > 0) {
      await delay(waitMs);
    }

    if (rand() < sim.failureRate) {
      return HttpResponse.json(
        {
          error: 'Simulated pricing service failure.',
          code: 'PRICE_SERVICE_ERROR',
          serverTime: getServerTimeIso(),
        },
        { status: 500 },
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      cartItems?: Array<{
        config: ItemConfig;
        quantity: number;
        status?: 'active' | 'expired';
      }>;
      couponCode?: string | null;
    };

    const result = previewPrice(body);
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.post('*/api/cart/reserve', async ({ request }) => {
    const body = (await request.json()) as {
      config: ItemConfig;
      quantity: number;
      idempotencyKey: string;
      expectedVersion: number;
    };
    const result = reserveCartItem(body);
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.post('*/api/cart/edit', async ({ request }) => {
    const body = (await request.json()) as {
      itemId: string;
      config: ItemConfig;
      quantity: number;
      expectedVersion: number;
    };
    const result = editCartItem(body);
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.post('*/api/cart/remove', async ({ request }) => {
    const body = (await request.json()) as {
      itemId: string;
      expectedVersion: number;
    };
    const result = removeCartItem(body);
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.delete('*/api/cart/:itemId', async ({ params, request }) => {
    const url = new URL(request.url);
    const queryVersion = url.searchParams.get('expectedVersion');
    let expectedVersion = queryVersion !== null ? Number(queryVersion) : NaN;

    if (Number.isNaN(expectedVersion)) {
      const body = (await request.json().catch(() => ({}))) as {
        expectedVersion?: number;
      };
      expectedVersion =
        typeof body.expectedVersion === 'number' ? body.expectedVersion : -1;
    }

    const result = removeCartItem({
      itemId: String(params.itemId),
      expectedVersion,
    });
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.post('*/api/checkout', async ({ request }) => {
    const body = (await request.json()) as {
      paymentMethod: 'card' | 'bkash' | 'cash';
      couponCode: string | null;
      idempotencyKey: string;
      expectedVersion: number;
    };
    const result = checkoutCart(body);
    return HttpResponse.json(result.body, { status: result.status });
  }),

  http.get('*/api/orders', () => {
    const result = getOrders();
    return HttpResponse.json(result.body, { status: result.status });
  }),
];
