import { priceItemUnit } from '../engines/pricingEngine';
import type {
  CartItemReservation,
  ItemConfig,
  MenuFixture,
  OptionId,
  StoredOrder,
} from '../types/domain';
import { formatPoishaAsBdt, formatWholeBdt } from '../utils/money';
import { downloadOrdersJson } from '../utils/ordersExport';
import { ShoppingBagIcon } from './Icons';

interface CartPanelProps {
  menu: MenuFixture;
  orders: StoredOrder[];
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

function findFirstSelectedImage(
  config: ItemConfig,
  menu: MenuFixture,
): string | undefined {
  for (const group of menu.groups) {
    const selections = config[group.id];
    if (!selections) continue;
    for (const option of group.options) {
      if ((selections[option.id] ?? 0) > 0 && option.image) {
        return option.image;
      }
    }
  }
  return undefined;
}

export function CartPanel({
  menu,
  orders,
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
      id="cart-panel"
      aria-label="Cart and Checkout"
      className="scroll-mt-24 rounded-2xl border border-[#e5e0d4] bg-white p-5 shadow-xs"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-[#171a16]">
          <ShoppingBagIcon className="h-4 w-4 text-[#14452f]" />
          <span>Cart Reservations ({cartItems.length})</span>
        </h2>
      </div>

      {conflictMessage && (
        <div
          role="alert"
          data-testid="conflict-banner"
          className="mb-4 rounded-xl border border-amber-300 bg-[#fbf4e4] p-3 text-xs text-[#7a5d1c]"
        >
          <div className="flex items-start justify-between gap-2">
            <span>{conflictMessage}</span>
            <button
              type="button"
              onClick={onDismissConflict}
              className="shrink-0 font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {cartItems.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#e5e0d4] bg-[#faf8f3] p-4 text-center text-xs text-[#6b6e66]">
          Your cart is empty. Configure a breakfast plate to reserve stock for 5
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
            const thumbImage = findFirstSelectedImage(item.config, menu);
            const { unitPricePoisha } = priceItemUnit(item.config, menu);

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
                className={`rounded-xl border p-3.5 ${
                  isExpired
                    ? 'border-rose-200 bg-[#fdecec]/60'
                    : isEditing
                      ? 'border-[#14452f] bg-[#e6f0eb]/50'
                      : 'border-[#e5e0d4] bg-[#faf8f3]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 gap-3">
                    <div
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e5e0d4] bg-white text-lg"
                    >
                      {thumbImage ? (
                        <img
                          src={thumbImage}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        '🍽️'
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#171a16]">
                          Qty {item.quantity}
                        </span>
                        <span className="text-xs font-semibold text-[#14452f]">
                          Unit {formatPoishaAsBdt(unitPricePoisha)} BDT
                        </span>
                        {isExpired ? (
                          <span className="rounded-full bg-[#fdecec] px-2.5 py-0.5 text-[11px] font-semibold text-[#b42318]">
                            Expired (Read-only)
                          </span>
                        ) : (
                          <span
                            data-testid={`countdown-${item.id}`}
                            className="rounded-full bg-[#e6f0eb] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#14452f]"
                          >
                            Reserved {formatCountdown(remainingMs)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#6b6e66]">
                        {summaryParts.join(', ')}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isExpired}
                      onClick={() => onEditItem(item)}
                      className="rounded-lg border border-[#e5e0d4] bg-white px-2.5 py-1 text-xs font-medium text-[#171a16] hover:bg-[#f6f3eb] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-[#b42318] hover:bg-[#fdecec]"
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

      <div className="mt-4 space-y-3 border-t border-[#efeae0] pt-4">
        <div>
          <label
            htmlFor="checkout-coupon-input"
            className="mb-1 block text-xs font-medium text-[#6b6e66]"
          >
            Coupon Code (optional)
          </label>
          <input
            id="checkout-coupon-input"
            type="text"
            value={couponCode}
            onChange={(e) => onCouponCodeChange(e.target.value)}
            placeholder="MORNING15"
            className="w-full rounded-xl border border-[#e5e0d4] bg-white px-3 py-1.5 text-sm text-[#171a16] focus:border-[#14452f] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="payment-method-select"
            className="mb-1 block text-xs font-medium text-[#6b6e66]"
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
              className="w-full rounded-xl border border-[#e5e0d4] bg-white px-3 py-2 text-sm text-[#171a16] focus:border-[#14452f] focus:outline-none"
            >
              <option value="card">Card</option>
              <option value="bkash">bKash</option>
              <option value="cash">Cash</option>
            </select>

            <button
              type="button"
              disabled={activeCount === 0 || isCheckingOut}
              aria-busy={isCheckingOut}
              onClick={onCheckout}
              className="shrink-0 rounded-xl bg-[#14452f] px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-[#0e3423] disabled:cursor-not-allowed disabled:bg-[#dfd8c8] disabled:text-[#7c786e]"
            >
              {isCheckingOut ? 'Paying...' : 'Pay'}
            </button>
          </div>
        </div>

        {checkoutError && (
          <p role="alert" className="text-xs font-medium text-[#b42318]">
            {checkoutError}
          </p>
        )}

        {lastOrder && (
          <div
            role="status"
            aria-live="polite"
            data-testid="order-confirmation"
            className="rounded-xl border border-[#14452f]/20 bg-[#e6f0eb] p-3 text-xs text-[#14452f]"
          >
            Order <strong>{lastOrder.id}</strong> confirmed! Paid{' '}
            <strong>{formatWholeBdt(lastOrder.pricing.payableBdt)} BDT</strong> via{' '}
            {lastOrder.paymentMethod}.
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[#efeae0] pt-3 text-[11px] text-[#6b6e66]">
          <span>Orders survive refresh</span>
          <button
            type="button"
            onClick={() =>
              downloadOrdersJson(orders, new Date(serverNowMs).toISOString())
            }
            className="rounded-lg border border-[#e5e0d4] bg-white px-2.5 py-1 font-semibold text-[#14452f] hover:bg-[#e6f0eb]"
          >
            Download orders.json
          </button>
        </div>
      </div>
    </section>
  );
}
