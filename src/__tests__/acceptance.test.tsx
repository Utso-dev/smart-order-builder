import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  askSalesAssistant,
  type GenAIClientLike,
} from '../assistant/geminiService';
import { getBestSellingOption } from '../assistant/statsTools';
import { priceCart, priceItemUnit } from '../engines/pricingEngine';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
import { MENU_FIXTURE, PROMO_CONFIG } from '../mocks/menuFixture';
import { server } from '../mocks/node';
import {
  configurePriceEndpoint,
  reserveCartItem,
} from '../mocks/serverStore';
import type {
  CartItemReservation,
  ItemConfig,
  MenuFixture,
  StoredOrder,
} from '../types/domain';
import type { OrdersExportDocument } from '../utils/ordersExport';

const configA: ItemConfig = {
  bread: { toast: 1 },
  eggs: { scrambled: 2 },
  protein: { sausage: 1 },
  extras: {},
  sauce: { ketchup: 1 },
};

const configB: ItemConfig = {
  bread: { croissant: 1 },
  eggs: { omelette: 2, fried: 2 },
  protein: { sausage: 1, bacon: 1 },
  extras: { hashbrown: 1, mushroom: 1 },
  sauce: { hollandaise: 1 },
};

const configC: ItemConfig = {
  bread: { paratha: 1 },
  eggs: { fried: 2 },
  protein: { tofu: 1 },
  extras: { cheese: 2, beans: 1, mushroom: 1 },
  sauce: { chili: 1 },
};

function makeReservation(
  id: string,
  config: ItemConfig,
  quantity: number,
  status: 'active' | 'expired' = 'active',
): CartItemReservation {
  return {
    id,
    config,
    quantity,
    reservedAt: '2026-11-26T09:00:00+06:00',
    expiresAt: '2026-11-26T09:05:00+06:00',
    status,
  };
}

function selectToastBreakfastInUi() {
  fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
  );
}

describe('Section 9 Full Acceptance Suite (TC-01 to TC-20)', () => {
  beforeEach(() => {
    localStorage.clear();
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('TC-01: Scrambled x3 (plus valid bread/protein) is blocked by eggs step 2', () => {
    const config: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 3 },
      protein: { sausage: 1 },
      extras: {},
      sauce: {},
    };
    const violations = validate(config, MENU_FIXTURE.groups, MENU_FIXTURE.rules);
    expect(violations.map((v) => v.id)).toEqual(['group-eggs-step']);
  });

  it('TC-02: Croissant + 3 extras is blocked by R3 overrideLimit (max 2 wins over base 4)', () => {
    const config: ItemConfig = {
      bread: { croissant: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: { hashbrown: 1, mushroom: 1, beans: 1 },
      sauce: {},
    };
    const violations = validate(config, MENU_FIXTURE.groups, MENU_FIXTURE.rules);
    expect(violations.map((v) => v.id)).toEqual(['R3']);
  });

  it('TC-03: Hollandaise with only Fried eggs is blocked by R1 requires', () => {
    const config: ItemConfig = {
      bread: { toast: 1 },
      eggs: { fried: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { hollandaise: 1 },
    };
    const violations = validate(config, MENU_FIXTURE.groups, MENU_FIXTURE.rules);
    expect(violations.map((v) => v.id)).toEqual(['R1']);
  });

  it('TC-04: Tofu + Beef Bacon and Chili + Hollandaise lists BOTH excludes violations (R2 and R4)', () => {
    const config: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { tofu: 1, bacon: 1 },
      extras: {},
      sauce: { chili: 1, hollandaise: 1 },
    };
    const violations = validate(config, MENU_FIXTURE.groups, MENU_FIXTURE.rules);
    expect(violations.map((v) => v.id)).toEqual(['R2', 'R4']);
  });

  it('TC-05: computes exact unit prices A = 380.00, B = 679.50 (P1), C = 490.00 (P2)', () => {
    expect(priceItemUnit(configA, MENU_FIXTURE).unitPricePoisha).toBe(38000);
    expect(priceItemUnit(configB, MENU_FIXTURE).unitPricePoisha).toBe(67950);
    expect(priceItemUnit(configC, MENU_FIXTURE).unitPricePoisha).toBe(49000);
  });

  it('TC-06: Cart B x1 + C x2 at 10:59:59 Asia/Dhaka -> Subtotal 1,659.50, C2 = 150.00, VAT 75.48, Payable 1,585', () => {
    const breakdown = priceCart(
      [
        { config: configB, quantity: 1 },
        { config: configC, quantity: 2 },
      ],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T10:59:59+06:00',
      'MORNING15',
    );
    expect(breakdown).toEqual({
      subtotalPoisha: 165950,
      appliedPromo: { id: 'C2', code: 'MORNING15', discountPoisha: 15000 },
      rejectedCoupons: [],
      discountPoisha: 15000,
      discountedSubtotalPoisha: 150950,
      vatPoisha: 7548,
      payableBdt: 1585,
    });
  });

  it('TC-07: Same cart at 11:00:00 Asia/Dhaka rejects MORNING15 -> C1 = 100.00, VAT 77.98, Payable 1,637', () => {
    const breakdown = priceCart(
      [
        { config: configB, quantity: 1 },
        { config: configC, quantity: 2 },
      ],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T11:00:00+06:00',
      'MORNING15',
    );
    expect(breakdown).toEqual({
      subtotalPoisha: 165950,
      appliedPromo: { id: 'C1', discountPoisha: 10000 },
      rejectedCoupons: [
        { code: 'MORNING15', reason: 'Valid only before 11:00 Asia/Dhaka' },
      ],
      discountPoisha: 10000,
      discountedSubtotalPoisha: 155950,
      vatPoisha: 7798,
      payableBdt: 1637,
    });
  });

  it('TC-08: Cart B x1 + C x2 leaves egg 0, cheese 0, croissant 1 and blocks any new item needing eggs', () => {
    const cart = [
      makeReservation('item-b', configB, 1),
      makeReservation('item-c', configC, 2),
    ];
    const emptyCheck = evaluateStock(
      MENU_FIXTURE.initialStock,
      cart,
      {},
      1,
      MENU_FIXTURE.groups,
    );
    expect(emptyCheck.maxAddablePerOption.fried).toBe(0);
    expect(emptyCheck.maxAddablePerOption.cheese).toBe(0);
    expect(emptyCheck.maxAddablePerOption.croissant).toBe(1);
    expect(emptyCheck.maxAddablePerOption.ketchup).toBe(Infinity);

    const newItemNeedsEgg = evaluateStock(
      MENU_FIXTURE.initialStock,
      cart,
      configA,
      1,
      MENU_FIXTURE.groups,
    );
    expect(newItemNeedsEgg.isAvailable).toBe(false);
    expect(newItemNeedsEgg.shortageMessage).toBe('Short: 2 egg');
  });

  it('TC-09: in Cart B x1 + C x2, editing B to Omelette x3 + Fried x1 is blocked with "Short: 1 egg"', () => {
    const cart = [
      makeReservation('item-b', configB, 1),
      makeReservation('item-c', configC, 2),
    ];
    const editedB: ItemConfig = {
      ...configB,
      eggs: { omelette: 3, fried: 1 }, // 6 + 1 = 7 eggs (+ 4 in C = 11 vs 10)
    };
    const res = evaluateStock(
      MENU_FIXTURE.initialStock,
      cart,
      editedB,
      1,
      MENU_FIXTURE.groups,
      'item-b',
    );
    expect(res.isAvailable).toBe(false);
    expect(res.shortageMessage).toBe('Short: 1 egg');
  });

  it('TC-10: in Cart B x1 + C x2, editing B to Omelette x1 + Fried x3 is allowed, B becomes 643.50, egg remaining 1', () => {
    const cart = [
      makeReservation('item-b', configB, 1),
      makeReservation('item-c', configC, 2),
    ];
    const editedB: ItemConfig = {
      ...configB,
      eggs: { omelette: 1, fried: 3 }, // 2 + 3 = 5 eggs (+ 4 in C = 9 vs 10 -> 1 left)
    };
    const res = evaluateStock(
      MENU_FIXTURE.initialStock,
      cart,
      editedB,
      1,
      MENU_FIXTURE.groups,
      'item-b',
    );
    expect(res.isAvailable).toBe(true);
    expect(res.maxAddablePerOption.fried).toBe(1);
    expect(priceItemUnit(editedB, MENU_FIXTURE).unitPricePoisha).toBe(64350);
  });

  it('TC-11: in Cart B x1 + C x2, changing C quantity 2 -> 3 is blocked with "Short: 2 egg, 2 cheese"', () => {
    const cart = [
      makeReservation('item-b', configB, 1),
      makeReservation('item-c', configC, 2),
    ];
    const res = evaluateStock(
      MENU_FIXTURE.initialStock,
      cart,
      configC,
      3,
      MENU_FIXTURE.groups,
      'item-c',
    );
    expect(res.isAvailable).toBe(false);
    expect(res.shortageMessage).toBe('Short: 2 egg, 2 cheese');
  });

  it('TC-12: discards out-of-order slow /api/price response so newer config price is preserved', async () => {
    vi.useFakeTimers();
    let call = 0;
    let resolveSlow!: (res: Response) => void;
    const slowPromise = new Promise<Response>((r) => {
      resolveSlow = r;
    });

    server.use(
      http.post('*/api/price', async ({ request }) => {
        call += 1;
        const body = (await request.json()) as {
          cartItems: Array<{ config: ItemConfig }>;
        };
        if (call === 1) return slowPromise;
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

    fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Decrease Toast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Paratha' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(screen.getByTestId('preview-subtotal')).toHaveTextContent(
      '400.00 BDT',
    );

    await act(async () => {
      resolveSlow(
        HttpResponse.json({
          pricing: {
            subtotalPoisha: 25000,
            appliedPromo: null,
            rejectedCoupons: [],
            discountPoisha: 0,
            discountedSubtotalPoisha: 25000,
            vatPoisha: 1250,
            payableBdt: 263,
          },
          serverTime: new Date(Date.now() + 90_000).toISOString(),
        }),
      );
      await Promise.resolve();
    });

    expect(screen.getByTestId('preview-subtotal')).toHaveTextContent(
      '400.00 BDT',
    );
  });

  it('TC-13: triple-clicking Add to Cart fires only one /api/cart/reserve request', async () => {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });

    server.use(
      http.post('*/api/cart/reserve', async ({ request }) => {
        calls += 1;
        await gate;
        const body = (await request.json()) as {
          config: ItemConfig;
          quantity: number;
          idempotencyKey: string;
          expectedVersion: number;
        };
        const res = reserveCartItem(body);
        return HttpResponse.json(res.body, { status: res.status });
      }),
    );

    render(<App />);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });
    selectToastBreakfastInUi();

    const addBtn = screen.getByRole('button', { name: 'Add to Cart' });
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);

    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
    await waitFor(() => expect(calls).toBe(1));

    await act(async () => release());
    await screen.findByText(/Qty 1/);
  });

  it('TC-14: preserves selections on /api/price failure with Retry and on mid-way reserve failure', async () => {
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 1 });
    render(<App />);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    selectToastBreakfastInUi();
    await screen.findByTestId('price-error');
    expect(screen.getByTestId('qty-toast')).toHaveTextContent('1');

    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.getByTestId('preview-subtotal')).toHaveTextContent(
        '380.00 BDT',
      ),
    );

    let failOnce = true;
    server.use(
      http.post('*/api/cart/reserve', async ({ request }) => {
        if (failOnce) {
          failOnce = false;
          return HttpResponse.json(
            {
              error: 'Temporary reserve error',
              serverTime: new Date(Date.now() + 90_000).toISOString(),
            },
            { status: 500 },
          );
        }
        const body = (await request.json()) as {
          config: ItemConfig;
          quantity: number;
          idempotencyKey: string;
          expectedVersion: number;
        };
        const res = reserveCartItem(body);
        return HttpResponse.json(res.body, { status: res.status });
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByTestId('conflict-banner');
    expect(screen.getByTestId('qty-toast')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByText(/Qty 1/);
  });

  it('TC-15: expires cart reservation after 5:00 server time, locks Edit, and allows Remove', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T03:00:00.000Z'));

    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    selectToastBreakfastInUi();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getByText(/0[45]:\d{2}/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(301_000);
    });

    expect(screen.getByText('Expired (Read-only)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByText(/Cart Reservations \(0\)/)).toBeInTheDocument();
  });

  it('TC-16: double-clicking Pay triggers only one /api/checkout request', async () => {
    let checkoutCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });

    server.use(
      http.post('*/api/checkout', async () => {
        checkoutCalls += 1;
        await gate;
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
            remainingStock: MENU_FIXTURE.initialStock,
            version: 3,
            serverTime: new Date(Date.now() + 90_000).toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<App />);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });
    selectToastBreakfastInUi();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByText(/Qty 1/);

    const payBtn = screen.getByRole('button', { name: 'Pay' });
    fireEvent.click(payBtn);
    fireEvent.click(payBtn);

    expect(screen.getByRole('button', { name: 'Paying...' })).toBeDisabled();
    await waitFor(() => expect(checkoutCalls).toBe(1));

    await act(async () => release());
    await screen.findByTestId('order-confirmation');
  });

  it('TC-17: survives simulated page refresh (remount) and exports valid orders.json with seed + new orders', async () => {
    const firstRender = render(<App />);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    selectToastBreakfastInUi();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByText(/Qty 1/);
    fireEvent.click(screen.getByRole('button', { name: 'Pay' }));
    await screen.findByTestId('order-confirmation');

    firstRender.unmount();
    render(<App />);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Order History (7)' }),
      ).toBeInTheDocument(),
    );

    let capturedBlob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(
      (blob: Blob | MediaSource) => {
        capturedBlob = blob as Blob;
        return 'blob:acceptance-orders';
      },
    );
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.click(screen.getByRole('button', { name: 'Order History (7)' }));
    const ordersView = await screen.findByRole('region', {
      name: 'Order History',
    });
    fireEvent.click(
      within(ordersView).getByRole('button', { name: 'Download orders.json' }),
    );

    const parsed = JSON.parse(await capturedBlob!.text()) as OrdersExportDocument;
    expect(parsed.orders).toHaveLength(7);
    expect(parsed.orders.map((o) => o.id)).toContain('ORD-1007');
  });

  it('TC-18: Sales Assistant immediately sees incremented order count via Gemini tool loop after checkout without reload', async () => {
    const mockClient = {
      models: {
        generateContent: vi
          .fn()
          .mockResolvedValueOnce({
            functionCalls: [{ id: 'tc18', name: 'getTotalOrders', args: {} }],
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'tc18',
                        name: 'getTotalOrders',
                        args: {},
                      },
                    },
                  ],
                },
              },
            ],
          })
          .mockResolvedValueOnce({
            text: 'Total orders is now 7.',
          }),
      },
    } as unknown as GenAIClientLike;

    render(
      <App
        askAssistantFn={(question, orders, menu, history) =>
          askSalesAssistant(question, orders, menu, history, {
            apiKey: 'mock-key',
            client: mockClient,
          })
        }
      />,
    );

    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    selectToastBreakfastInUi();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByText(/Qty 1/);
    fireEvent.click(screen.getByRole('button', { name: 'Pay' }));
    await screen.findByTestId('order-confirmation');

    // Open floating assistant and immediately query without page reload
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Sales Assistant' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Total orders and revenue?' }),
    );
    expect(await screen.findByText('Total orders is now 7.')).toBeInTheDocument();

    const secondCallContents = (
      mockClient.models.generateContent as ReturnType<typeof vi.fn>
    ).mock.calls[1][0].contents;
    expect(
      JSON.stringify(secondCallContents[secondCallContents.length - 1]),
    ).toContain('"totalOrders":7');
  });

  it('TC-19: getBestSellingOption adapts dynamically when menu fixture and orders change', () => {
    const customMenu: MenuFixture = {
      productId: 'brunch',
      productName: 'Custom Brunch',
      basePricePoisha: 20000,
      groups: [
        {
          id: 'main',
          name: 'Main',
          min: 1,
          max: 2,
          options: [
            {
              id: 'avocado',
              name: 'Smashed Avocado',
              pricePoisha: 5000,
              ingredients: { avocado: 1 },
            },
            {
              id: 'brioche',
              name: 'Brioche',
              pricePoisha: 4000,
              ingredients: { brioche: 1 },
            },
          ],
        },
      ],
      rules: [],
      initialStock: { avocado: 20, brioche: 20 },
    };

    const customOrders: StoredOrder[] = [
      {
        id: 'ORD-CUSTOM-1',
        createdAt: '2026-11-26T09:00:00+06:00',
        paymentMethod: 'card',
        couponCode: null,
        lines: [
          {
            qty: 3,
            options: { avocado: 2, brioche: 1 },
            unitPricePoisha: 34000,
            lineTotalPoisha: 102000,
          },
        ],
        pricing: {
          subtotalPoisha: 102000,
          appliedPromo: null,
          rejectedCoupons: [],
          discountPoisha: 0,
          discountedSubtotalPoisha: 102000,
          vatPoisha: 5100,
          payableBdt: 1071,
        },
      },
    ];

    expect(getBestSellingOption(customOrders, customMenu)).toEqual({
      optionId: 'avocado',
      name: 'Smashed Avocado',
      totalUnits: 6,
    });
  });

  it('TC-20: refuses unavailable customer identity queries via mocked Gemini SDK without inventing names', async () => {
    const mockClient = {
      models: {
        generateContent: vi.fn().mockResolvedValueOnce({
          text: 'Customer identities are not stored in order records, so I cannot determine who our best customer is.',
        }),
      },
    } as unknown as GenAIClientLike;

    const result = await askSalesAssistant(
      'Who is our best customer?',
      [],
      MENU_FIXTURE,
      [],
      { apiKey: 'mock-key', client: mockClient },
    );

    expect(result.reply).toMatch(/not stored in order records/i);
    expect(result.toolsUsed).toEqual([]);
  });
});
