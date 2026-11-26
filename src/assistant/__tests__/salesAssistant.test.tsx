import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { SalesAssistant } from '../../components/SalesAssistant';
import { MENU_FIXTURE } from '../../mocks/menuFixture';
import { configurePriceEndpoint, getOrders } from '../../mocks/serverStore';
import type { StoredOrder } from '../../types/domain';
import {
  askSalesAssistant,
  executeStatsTool,
  type GenAIClientLike,
  SALES_ASSISTANT_SYSTEM_INSTRUCTION,
  SALES_TOOL_DECLARATIONS,
} from '../geminiService';
import {
  getAverageOrderValue,
  getBestSellingOption,
  getCouponUsageCount,
  getOrdersByDate,
  getRevenueByPaymentMethod,
  getTotalOrders,
  getTotalRevenue,
} from '../statsTools';

function getSeededOrders(): StoredOrder[] {
  const result = getOrders();
  return (result.body as { orders: StoredOrder[] }).orders;
}

describe('statsTools pure analytics', () => {
  it('computes accurate metrics across the 6 seeded orders', () => {
    const orders = getSeededOrders();

    // ORD-1001: 339, ORD-1002: 713, ORD-1003: 1271, ORD-1004: 551, ORD-1005: 903, ORD-1006: 1123
    expect(getTotalOrders(orders)).toEqual({ totalOrders: 6 });

    const totalRev = getTotalRevenue(orders);
    expect(totalRev.totalRevenueBdt).toBe(
      orders.reduce((s, o) => s + o.pricing.payableBdt, 0),
    );

    const best = getBestSellingOption(orders, MENU_FIXTURE);
    expect(best.optionId).toBe('fried');
    expect(best.name).toBe('Fried');
    expect(best.totalUnits).toBe(10);

    const byPayment = getRevenueByPaymentMethod(orders);
    expect(byPayment.card + byPayment.bkash + byPayment.cash).toBe(
      totalRev.totalRevenueBdt,
    );
    expect(byPayment.cash).toBe(1271);

    const avg = getAverageOrderValue(orders);
    expect(avg.averageOrderValueBdt).toBe(
      Math.round((totalRev.totalRevenueBdt / 6) * 100) / 100,
    );

    // MORNING15 applied in ORD-1001, ORD-1003, ORD-1005; rejected in ORD-1006 (subtotal 1169.50 < 1200) -> count 3, C1 -> 0
    expect(getCouponUsageCount(orders, 'MORNING15')).toEqual({ count: 3 });
    expect(getCouponUsageCount(orders, 'C1')).toEqual({ count: 0 });

    // Date filter in Asia/Dhaka: 2026-11-20 has ORD-1001 & ORD-1002
    const nov20 = getOrdersByDate(orders, '2026-11-20');
    expect(nov20.date).toBe('2026-11-20');
    expect(nov20.orderCount).toBe(2);
    expect(nov20.revenueBdt).toBe(
      orders[0].pricing.payableBdt + orders[1].pricing.payableBdt,
    );
  });
});

describe('geminiService tool-calling loop and error handling', () => {
  it('declares all 7 tools, executes functionCall -> functionResponse loop, and never sends raw orders', async () => {
    const orders = getSeededOrders();
    expect(SALES_TOOL_DECLARATIONS).toHaveLength(7);

    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          { id: 'call-1', name: 'getTotalOrders', args: {} },
          {
            id: 'call-2',
            name: 'getCouponUsageCount',
            args: { couponCode: 'MORNING15' },
          },
        ],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { functionCall: { id: 'call-1', name: 'getTotalOrders', args: {} } },
                {
                  functionCall: {
                    id: 'call-2',
                    name: 'getCouponUsageCount',
                    args: { couponCode: 'MORNING15' },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'There are 6 orders and MORNING15 was applied 3 times.',
      });

    const mockClient = {
      models: { generateContent },
    } as unknown as GenAIClientLike;

    const result = await askSalesAssistant(
      'How many orders and MORNING15 uses?',
      orders,
      MENU_FIXTURE,
      [],
      { apiKey: 'test-key', client: mockClient },
    );

    expect(result.reply).toBe(
      'There are 6 orders and MORNING15 was applied 3 times.',
    );
    expect(result.toolsUsed).toEqual(['getTotalOrders', 'getCouponUsageCount']);
    expect(generateContent).toHaveBeenCalledTimes(2);

    // Ensure raw orders are never serialized into Gemini contents
    const firstCallArg = generateContent.mock.calls[0][0];
    const firstCallPayload = JSON.stringify(firstCallArg);
    expect(firstCallPayload).not.toContain('ORD-1001');
    expect(firstCallArg.config?.systemInstruction).toBe(
      SALES_ASSISTANT_SYSTEM_INSTRUCTION,
    );

    // Second call includes tool response outputs
    const secondCallContents = generateContent.mock.calls[1][0].contents;
    const toolResponseText = JSON.stringify(
      secondCallContents[secondCallContents.length - 1],
    );
    expect(toolResponseText).toContain('"totalOrders":6');
    expect(toolResponseText).toContain('"count":3');
  });

  it('TC-20: systemInstruction forbids inventing unavailable data such as customer identities', () => {
    expect(SALES_ASSISTANT_SYSTEM_INSTRUCTION).toMatch(
      /not stored in order records/i,
    );
    expect(SALES_ASSISTANT_SYSTEM_INSTRUCTION).toMatch(/never invent/i);
  });

  it('handles missing API key, invalid key (401/403), rate limit (429), and network errors cleanly', async () => {
    const orders = getSeededOrders();

    await expect(
      askSalesAssistant('Total orders?', orders, MENU_FIXTURE, [], {
        apiKey: '   ',
      }),
    ).rejects.toThrow(/Missing Gemini API key/i);

    const makeErrorClient = (err: unknown) =>
      ({
        models: {
          generateContent: vi.fn().mockRejectedValue(err),
        },
      }) as unknown as GenAIClientLike;

    await expect(
      askSalesAssistant('Total orders?', orders, MENU_FIXTURE, [], {
        apiKey: 'bad',
        client: makeErrorClient({ status: 401, message: 'API_KEY_INVALID' }),
      }),
    ).rejects.toThrow(/Invalid or unauthorized Gemini API key/i);

    await expect(
      askSalesAssistant('Total orders?', orders, MENU_FIXTURE, [], {
        apiKey: 'ok',
        client: makeErrorClient({ status: 429, message: 'RESOURCE_EXHAUSTED' }),
      }),
    ).rejects.toThrow(/rate limit or quota exceeded/i);

    await expect(
      askSalesAssistant('Total orders?', orders, MENU_FIXTURE, [], {
        apiKey: 'ok',
        client: makeErrorClient(new TypeError('Failed to fetch')),
      }),
    ).rejects.toThrow(/Network error/i);

    // Falls back to gemini-3.8-flash when gemini-2.5-flash returns 404 NOT_FOUND
    const fallbackGenerate = vi
      .fn()
      .mockRejectedValueOnce({ status: 404, message: 'NOT_FOUND' })
      .mockResolvedValueOnce({ text: 'Fallback model answered.' });
    const fallbackResult = await askSalesAssistant(
      'Total orders?',
      orders,
      MENU_FIXTURE,
      [],
      {
        apiKey: 'ok',
        client: {
          models: { generateContent: fallbackGenerate },
        } as unknown as GenAIClientLike,
      },
    );
    expect(fallbackResult.reply).toBe('Fallback model answered.');
    expect(fallbackGenerate).toHaveBeenCalledTimes(2);
    expect(fallbackGenerate.mock.calls[0][0].model).toBe('gemini-2.5-flash');
    expect(fallbackGenerate.mock.calls[1][0].model).toBe(
      'gemini-3.5-flash-lite',
    );
  });
});

describe('SalesAssistant UI & live checkout sync (TC-18)', () => {
  beforeEach(() => {
    localStorage.clear();
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
  });

  it('TC-18: immediately reflects newly checked-out order in Sales Assistant state without page reload', async () => {
    render(<App />);

    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Open Sales Assistant' }),
      ).toHaveTextContent('6');
    });

    // Reserve and pay for a new order without reloading
    fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));

    await screen.findByText(/Qty 1/);
    fireEvent.click(screen.getByRole('button', { name: 'Pay' }));

    await screen.findByTestId('order-confirmation');
    // Sales Assistant floating launcher immediately shows 7 orders without page reload
    expect(
      screen.getByRole('button', { name: 'Open Sales Assistant' }),
    ).toHaveTextContent('7');

    fireEvent.click(
      screen.getByRole('button', { name: 'Open Sales Assistant' }),
    );
    expect(
      screen.getByText('Live analytics across 7 order(s)'),
    ).toBeInTheDocument();
  });

  it('renders quick-question chips, collapses/expands, and displays assistant reply & errors', async () => {
    const orders = getSeededOrders();
    const mockAsk = vi.fn(
      async (question: string, liveOrders: StoredOrder[]) => {
        if (question === 'Who is our best customer?') {
          return {
            reply:
              'Customer identities are not stored in order records, so I cannot identify a best customer.',
            toolsUsed: [],
          };
        }
        const total = executeStatsTool(
          'getTotalOrders',
          {},
          liveOrders,
          MENU_FIXTURE,
        );
        return {
          reply: `Total orders: ${String(total.totalOrders)}`,
          toolsUsed: ['getTotalOrders'],
        };
      },
    );

    render(
      <SalesAssistant
        orders={orders}
        menu={MENU_FIXTURE}
        askFn={mockAsk}
      />,
    );

    // Open floating assistant from bottom-right button
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Sales Assistant' }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Total orders and revenue?' }),
    );
    expect(await screen.findByText('Total orders: 6')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Who is our best customer?' }),
    );
    expect(
      await screen.findByText(/Customer identities are not stored/i),
    ).toBeInTheDocument();

    // Close and re-open
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('assistant-messages')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Sales Assistant' }),
    );
    expect(screen.getByTestId('assistant-messages')).toBeInTheDocument();
  });
});
