import { render, screen } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { MENU_FIXTURE, PROMO_CONFIG } from '../mocks/menuFixture';
import ordersSeed from '../mocks/orders.seed.json';
import { server } from './setup';

describe('project setup smoke test', () => {
  it('loads menu fixture, promo config, and seed orders', () => {
    expect(MENU_FIXTURE.productId).toBe('breakfast');
    expect(MENU_FIXTURE.basePricePoisha).toBe(25000);
    expect(MENU_FIXTURE.groups).toHaveLength(5);
    expect(MENU_FIXTURE.rules).toHaveLength(4);
    expect(PROMO_CONFIG.c1.minSubtotalPoisha).toBe(120000);
    expect(PROMO_CONFIG.c2.code).toBe('MORNING15');
    expect(ordersSeed.orders).toHaveLength(6);
  });

  it('supports jsdom, jest-dom, and MSW server handlers', async () => {
    server.use(
      http.get('https://example.test/health', () =>
        HttpResponse.json({ ok: true, product: MENU_FIXTURE.productName }),
      ),
    );

    const res = await fetch('https://example.test/health');
    const data = (await res.json()) as { ok: boolean; product: string };
    expect(data).toEqual({ ok: true, product: 'Build Your Breakfast' });

    render(<div>{data.product}</div>);
    expect(screen.getByText('Build Your Breakfast')).toBeInTheDocument();
  });
});
