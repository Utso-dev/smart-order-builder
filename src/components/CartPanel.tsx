import type {
  CartItemReservation,
  MenuFixture,
  OptionId,
  StoredOrder,
} from '../types/domain';
import { formatWholeBdt } from '../utils/money';

interface CartPanelProps {
  menu: MenuFixture;
  cartItems: CartItemReservation[];
  serverNowMs: number;
  editingItemId: string | null;
  conflictMessage: string | null;
  couponCode: string;
  paymentMethod: 'card' | 'bkash' | 'cash';
  isCheckingOut: boolean;
  checkoutError: string | null;
  lastOrder: StoredOrder | null;
  onDismissConflict: () => void;
  onEditItem: (item: CartItemReservation) => void;
  onRemoveItem: (itemId: string) => void;
  onCouponCodeChange: (code: string) => void;
  onPaymentMethodChange: (method: 'card' | 'bkash' | 'cash') => void;
  onCheckout: () => void;
}

function buildOptionNameLookup(menu: MenuFixture): Record<OptionId, string> {
  const map: Record<OptionId, string> = {};
  for (const group of menu.groups) {
    for (const option of group.options) {
      map[option.id] = option.name;
    }
  }
  return map;
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function CartPanel({
  menu,
  cartItems,
  serverNowMs,
  editingItemId,
  conflictMessage,
  couponCode,
  paymentMethod,
  isCheckingOut,
  checkoutError,
  lastOrder,
  onDismissConflict,
  onEditItem,
  onRemoveItem,
  onCouponCodeChange,
  onPaymentMethodChange,
  onCheckout,
}: CartPanelProps) {
  const optionNames = buildOptionNameLookup(menu);
  const activeCount = cartItems.filter(
    (item) =>
      item.status === 'active' && Date.parse(item.expiresAt) > serverNowMs,
  ).length;

  return (
    <section
      aria-label="Cart and Checkout"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">
          Cart Reservations ({cartItems.length})
        </h2>
      </div>

      {conflictMessage && (
        <div
          role="alert"
          data-testid="conflict-banner"
          className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <div className="flex items-start justify-between gap-2">
            <span>{conflictMessage}</span>
            <button
              type="button"
              onClick={onDismissConflict}
              className="shrink-0 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {cartItems.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">
          Your cart is empty. Configure a breakfast item to reserve stock for 5
          minutes.
        </p>
      ) : (
        <ul className="space-y-3">
          {cartItems.map((item) => {
            const remainingMs = Math.max(
              0,
              Date.parse(item.expiresAt) - serverNowMs,
            );
            const isExpired = item.status === 'expired' || remainingMs <= 0;
            const isEditing = editingItemId === item.id;

            const summaryParts: string[] = [];
            for (const selections of Object.values(item.config)) {
              if (!selections) continue;
              for (const [optId, qty] of Object.entries(selections)) {
                if (qty > 0) {
                  summaryParts.push(`${qty}x ${optionNames[optId] ?? optId}`);
                }
              }
            }

            return (
              <li
                key={item.id}
                data-testid={`cart-item-${item.id}`}
                className={`rounded-lg border p-3.5 ${
                  isExpired
                    ? 'border-rose-200 bg-rose-50/50'
                    : isEditing
                      ? 'border-indigo-300 bg-indigo-50/40'
                      : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        Qty {item.quantity}
                      </span>
                      {isExpired ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                          Expired (Read-only)
                        </span>
                      ) : (
                        <span
                          data-testid={`countdown-${item.id}`}
                          className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-800"
                        >
                          {formatCountdown(remainingMs)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {summaryParts.join(', ')}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isExpired}
                      onClick={() => onEditItem(item)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Checkout Controls */}
      <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
        <div>
          <label
            htmlFor="checkout-coupon-input"
            className="mb-1 block text-xs font-medium text-slate-600"
          >
            Coupon Code (optional)
          </label>
          <input
            id="checkout-coupon-input"
            type="text"
            value={couponCode}
            onChange={(e) => onCouponCodeChange(e.target.value)}
            placeholder="MORNING15"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="payment-method-select"
            className="mb-1 block text-xs font-medium text-slate-600"
          >
            Payment Method
          </label>
          <div className="flex gap-2">
            <select
              id="payment-method-select"
              value={paymentMethod}
              onChange={(e) =>
                onPaymentMethodChange(
                  e.target.value as 'card' | 'bkash' | 'cash',
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="card">Card</option>
              <option value="bkash">bKash</option>
              <option value="cash">Cash</option>
            </select>

            <button
              type="button"
              disabled={activeCount === 0 || isCheckingOut}
              onClick={onCheckout}
              className="shrink-0 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
            >
              {isCheckingOut ? 'Paying...' : 'Pay'}
            </button>
          </div>
        </div>

        {checkoutError && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
            {checkoutError}
          </p>
        )}

        {lastOrder && (
          <div
            data-testid="order-confirmation"
            className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
          >
            Order <strong>{lastOrder.id}</strong> confirmed! Paid{' '}
            <strong>{formatWholeBdt(lastOrder.pricing.payableBdt)} BDT</strong> via{' '}
            {lastOrder.paymentMethod}.
          </div>
        )}
      </div>
    </section>
  );
}
