import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { server } from '../../mocks/node';
import {
  configurePriceEndpoint,
  reserveCartItem,
} from '../../mocks/serverStore';
import type { ItemConfig } from '../../types/domain';

function selectValidToastBreakfast() {
  fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
  );
}

async function waitForMenuLoaded() {
  return screen.findByRole('heading', {
    level: 1,
    name: 'Build Your Breakfast',
  });
}

describe('Breakfast Builder UI (App, BuilderPanel, PricePreviewCard, CartPanel)', () => {
  beforeEach(() => {
    localStorage.clear();
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders dynamic menu, disables + when remaining is 0, shows violations & shortages, and persists draft across reload', async () => {
    const { unmount } = render(<App />);

    await waitForMenuLoaded();

    // Croissant has stock 2 -> initially Left: 2; clicking + twice disables +
    expect(screen.getByTestId('remaining-croissant')).toHaveTextContent('Left: 2');
    const incCroissant = screen.getByRole('button', {
      name: 'Increase Croissant',
    });
    fireEvent.click(incCroissant);
    fireEvent.click(incCroissant);
    expect(screen.getByTestId('remaining-croissant')).toHaveTextContent('Left: 0');
    expect(incCroissant).toBeDisabled();

    // Selecting 1 Fried egg + Tofu + Sausage shows multiple violations and disables Add to Cart
    fireEvent.click(screen.getByRole('button', { name: 'Increase Fried' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Tofu' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
    );

    expect(screen.getByTestId('rule-violations')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeDisabled();

    // Part G: Unmount and remount preserves unfinished builder configuration from localStorage
    unmount();
    render(<App />);
    await waitForMenuLoaded();
    expect(screen.getByTestId('qty-croissant')).toHaveTextContent('2');
    expect(screen.getByTestId('qty-tofu')).toHaveTextContent('1');
  });

  it('TC-12: debounces /api/price by 300ms and prevents older slow response from overwriting newer config', async () => {
    vi.useFakeTimers();
    let priceCallCount = 0;

    let resolveFirst!: (value: Response) => void;
    const firstPromise = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });

    server.use(
      http.post('*/api/price', async ({ request }) => {
        priceCallCount += 1;
        const body = (await request.json()) as {
          cartItems: Array<{ config: ItemConfig; quantity: number }>;
        };

        if (priceCallCount === 1) {
          return firstPromise;
        }

        // Second request returns newer price (679.50 BDT or 400.00 BDT)
        const hasParatha =
          (body.cartItems[0]?.config?.bread?.paratha ?? 0) > 0;
        const subtotalPoisha = hasParatha ? 40000 : 38000;
        return HttpResponse.json({
          pricing: {
            subtotalPoisha,
            appliedPromo: null,
            rejectedCoupons: [],
            discountPoisha: 0,
            discountedSubtotalPoisha: subtotalPoisha,
            vatPoisha: Math.floor((subtotalPoisha * 5 + 50) / 100),
            payableBdt: Math.round((subtotalPoisha * 1.05) / 100),
          },
          serverTime: new Date(Date.now() + 90_000).toISOString(),
        });
      }),
    );

    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Build Your Breakfast' }),
    ).toBeInTheDocument();

    // Config 1: Toast + 2 Scrambled + Sausage -> wait 300ms debounce to fire slow request #1
    fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(priceCallCount).toBe(1);

    // Config 2: Switch to Paratha -> wait 300ms debounce to fire fast request #2
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Toast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Paratha' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(priceCallCount).toBe(2);
    expect(screen.getByTestId('preview-subtotal')).toHaveTextContent('400.00 BDT');

    // Now resolve the stale slow request #1 with an old subtotal (123.00)
    await act(async () => {
      resolveFirst(
        HttpResponse.json({
          pricing: {
            subtotalPoisha: 12300,
            appliedPromo: null,
            rejectedCoupons: [],
            discountPoisha: 0,
            discountedSubtotalPoisha: 12300,
            vatPoisha: 615,
            payableBdt: 129,
          },
          serverTime: new Date(Date.now() + 90_000).toISOString(),
        }),
      );
      await Promise.resolve();
    });

    // Newer price (400.00 BDT) must NOT be overwritten by stale response (123.00 BDT)
    expect(screen.getByTestId('preview-subtotal')).toHaveTextContent('400.00 BDT');
  });

  it('TC-14: preserves configuration on /api/price failure and succeeds via Retry button', async () => {
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 1 });
    render(<App />);
    await waitForMenuLoaded();

    selectValidToastBreakfast();

    // Selected options appear in the "Your configuration" preview card
    const configPreview = screen.getByTestId('selected-configuration');
    expect(configPreview).toHaveTextContent('Toast');
    expect(configPreview).toHaveTextContent('Scrambled x2');
    expect(configPreview).toHaveTextContent('Chicken Sausage');

    const errorBanner = await screen.findByTestId('price-error');
    expect(errorBanner).toBeInTheDocument();
    // User selections preserved
    expect(screen.getByTestId('qty-toast')).toHaveTextContent('1');
    expect(screen.getByTestId('qty-scrambled')).toHaveTextContent('2');

    // Fix server and click Retry
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByTestId('preview-subtotal')).toHaveTextContent('380.00 BDT');
    });
  });

  it('TC-13 & TC-16: prevents double-clicks on Add to Cart and Pay with disabled states and idempotencyKey', async () => {
    let reserveCalls = 0;
    let checkoutCalls = 0;

    let releaseReserve!: () => void;
    const reserveGate = new Promise<void>((r) => {
      releaseReserve = r;
    });

    let releaseCheckout!: () => void;
    const checkoutGate = new Promise<void>((r) => {
      releaseCheckout = r;
    });

    server.use(
      http.post('*/api/cart/reserve', async ({ request }) => {
        reserveCalls += 1;
        await reserveGate;
        const body = (await request.json()) as {
          config: ItemConfig;
          quantity: number;
          idempotencyKey: string;
          expectedVersion: number;
        };
        const result = reserveCartItem(body);
        return HttpResponse.json(result.body, { status: result.status });
      }),
      http.post('*/api/checkout', async () => {
        checkoutCalls += 1;
        await checkoutGate;
        return HttpResponse.json(
          {
            order: {
              id: 'ORD-1007',
              createdAt: new Date().toISOString(),
              paymentMethod: 'card',
              couponCode: null,
              lines: [],
              pricing: {
                subtotalPoisha: 38000,
                appliedPromo: null,
                rejectedCoupons: [],
                discountPoisha: 0,
                discountedSubtotalPoisha: 38000,
                vatPoisha: 1900,
                payableBdt: 399,
              },
            },
            cartItems: [],
            remainingStock: { croissant: 2 },
            version: 3,
            serverTime: new Date(Date.now() + 90_000).toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<App />);
    await waitForMenuLoaded();

    selectValidToastBreakfast();

    const addBtn = screen.getByRole('button', { name: 'Add to Cart' });
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);

    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
    await waitFor(() => {
      expect(reserveCalls).toBe(1);
    });

    await act(async () => {
      releaseReserve();
    });

    await screen.findByText(/Qty 1/);

    const payBtn = screen.getByRole('button', { name: 'Pay' });
    fireEvent.click(payBtn);
    fireEvent.click(payBtn);
    fireEvent.click(payBtn);

    expect(screen.getByRole('button', { name: 'Paying...' })).toBeDisabled();
    await waitFor(() => {
      expect(checkoutCalls).toBe(1);
    });

    await act(async () => {
      releaseCheckout();
    });

    await screen.findByTestId('order-confirmation');
    expect(screen.getByTestId('order-confirmation')).toHaveTextContent('ORD-1007');
  });

  it('TC-15 & D3: syncs countdown to serverClockOffset, marks expired items read-only, and preserves mid-edit selections with Re-add as New Item', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T03:00:00.000Z'));

    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    selectValidToastBreakfast();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
      await vi.advanceTimersByTimeAsync(50);
    });

    // Countdown should start near 05:00 (04:59 or 05:00)
    const countdown = screen.getByText(/0[45]:\d{2}/);
    expect(countdown).toBeInTheDocument();

    // Start editing the reserved item and modify an option (unsaved selection)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Ketchup' }));
    expect(screen.getByTestId('qty-ketchup')).toHaveTextContent('1');

    // Advance past 5 minutes -> item becomes Expired (Read-only)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(301_000);
    });

    expect(screen.getByText('Expired (Read-only)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove' })).not.toBeDisabled();

    // D3: Unsaved selections preserved with expiry alert and Re-add as New Item button
    expect(screen.getByTestId('qty-ketchup')).toHaveTextContent('1');
    const readdButtons = screen.getAllByRole('button', {
      name: 'Re-add as New Item',
    });
    expect(readdButtons.length).toBeGreaterThanOrEqual(1);

    await act(async () => {
      fireEvent.click(readdButtons[0]);
      await vi.advanceTimersByTimeAsync(50);
    });

    // Re-added as fresh active reservation with a new countdown
    expect(screen.queryByText('Expired (Read-only)')).not.toBeInTheDocument();
    expect(screen.getByText(/0[45]:\d{2}/)).toBeInTheDocument();
  });

  it('D1: handles 409 Conflict from multi-tab update, keeps builder inputs, shows conflict banner, and syncs stock', async () => {
    render(<App />);
    await waitForMenuLoaded();

    // Simulate Tab 2 reserving all 2 croissants behind the scenes (version 1 -> 2)
    reserveCartItem({
      config: {
        bread: { croissant: 1 },
        eggs: { scrambled: 2 },
        protein: { sausage: 1 },
        extras: {},
        sauce: {},
      },
      quantity: 2,
      idempotencyKey: 'tab-2-reserve',
      expectedVersion: 1,
    });

    // Tab 1 (still on stale version 1) configures Croissant and clicks Add to Cart
    fireEvent.click(screen.getByRole('button', { name: 'Increase Croissant' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));

    const conflictBanner = await screen.findByTestId('conflict-banner');
    expect(conflictBanner).toHaveTextContent('Short: 1 croissant');

    // User's builder inputs are kept intact and updated shortage is visible
    expect(screen.getByTestId('qty-croissant')).toHaveTextContent('1');
    expect(screen.getByTestId('stock-shortages')).toHaveTextContent(
      'Short: 1 croissant',
    );
  });
});
