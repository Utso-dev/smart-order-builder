import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { configurePriceEndpoint } from '../../mocks/serverStore';
import type { OrdersExportDocument } from '../../utils/ordersExport';

describe('Checkout, OrdersHistoryModal, and orders.json export (TC-17)', () => {
  beforeEach(() => {
    localStorage.clear();
    configurePriceEndpoint({ minLatencyMs: 0, maxLatencyMs: 0, failureRate: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('completes checkout with payment method + coupon, updates live orders without reload, and exports valid orders.json (TC-17)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-26T03:00:00.000Z')); // 09:00 Asia/Dhaka (MORNING15 valid)

    render(<App />);

    await screen.findByRole('heading', {
      level: 1,
      name: 'Build Your Breakfast',
    });

    // Initially 6 seed orders loaded in header Order History button
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Order History (6)' }),
      ).toBeInTheDocument();
    });

    // Configure Breakfast A (Toast + 2 Scrambled + 1 Chicken Sausage = 380.00 BDT)
    fireEvent.click(screen.getByRole('button', { name: 'Increase Toast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Scrambled' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Chicken Sausage' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }));

    await screen.findByText(/Qty 1/);

    // Use CartPanel's payment method selector (bkash) and optional coupon input (MORNING15)
    fireEvent.change(screen.getByLabelText('Payment Method'), {
      target: { value: 'bkash' },
    });
    fireEvent.change(screen.getByLabelText('Coupon Code (optional)'), {
      target: { value: 'MORNING15' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pay' }));

    // Confirmation shows ORD-1007 locked at server time with MORNING15 (339 BDT) and bKash
    const confirmation = await screen.findByTestId('order-confirmation');
    expect(confirmation).toHaveTextContent('ORD-1007');
    expect(confirmation).toHaveTextContent('339 BDT');
    expect(confirmation).toHaveTextContent('bkash');

    // Cart cleared & Order History count updated immediately to 7 without page reload
    expect(screen.getByText(/Cart Reservations \(0\)/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Order History (7)' }),
    ).toBeInTheDocument();
    // Available stock updated permanently (sausage was 4, sold 1 -> Left: 3)
    expect(screen.getByTestId('remaining-sausage')).toHaveTextContent('Left: 3');

    // Open OrdersHistoryModal and verify all 6 seed orders + ORD-1007
    fireEvent.click(screen.getByRole('button', { name: 'Order History (7)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Order History' });

    for (const id of [
      'ORD-1001',
      'ORD-1002',
      'ORD-1003',
      'ORD-1004',
      'ORD-1005',
      'ORD-1006',
      'ORD-1007',
    ]) {
      expect(within(dialog).getByTestId(`stored-order-${id}`)).toBeInTheDocument();
    }

    // Verify ORD-1006 rejected coupon and ORD-1007 applied promo appear in modal
    expect(within(dialog).getByTestId('stored-order-ORD-1006')).toHaveTextContent(
      'Rejected MORNING15: Valid only before 11:00 Asia/Dhaka',
    );
    expect(within(dialog).getByTestId('stored-order-ORD-1007')).toHaveTextContent(
      'Applied: MORNING15',
    );

    // TC-17: Download orders.json produces formatted valid JSON with all 7 orders
    let capturedBlob: Blob | null = null;
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation((blob: Blob | MediaSource) => {
        capturedBlob = blob as Blob;
        return 'blob:mock-orders-url';
      });
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Download orders.json' }),
    );

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-orders-url');
    expect(capturedBlob).not.toBeNull();

    const exportedText = await capturedBlob!.text();
    const parsed = JSON.parse(exportedText) as OrdersExportDocument;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.currency).toBe('BDT');
    expect(parsed.orders).toHaveLength(7);
    expect(parsed.orders.map((o) => o.id)).toEqual([
      'ORD-1001',
      'ORD-1002',
      'ORD-1003',
      'ORD-1004',
      'ORD-1005',
      'ORD-1006',
      'ORD-1007',
    ]);
    expect(parsed.orders[6].paymentMethod).toBe('bkash');
    expect(parsed.orders[6].pricing.appliedPromo).toEqual({
      id: 'C2',
      code: 'MORNING15',
      discountPoisha: 5700,
    });
  });
});
