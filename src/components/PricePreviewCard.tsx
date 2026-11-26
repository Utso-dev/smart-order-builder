import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { previewPrice } from '../mocks/serverStore';
import type {
  CartItemReservation,
  ItemConfig,
  MenuFixture,
  PricingBreakdown,
  StockValidationResult,
  Violation,
} from '../types/domain';
import { formatPoishaAsBdt, formatWholeBdt } from '../utils/money';

interface PricePreviewCardProps {
  menu: MenuFixture;
  cartItems: CartItemReservation[];
  builderConfig: ItemConfig;
  builderQuantity: number;
  editingItemId: string | null;
  expiredWhileEditing: boolean;
  violations: Violation[];
  stockResult: StockValidationResult;
  isSubmitting: boolean;
  couponCode: string;
  onCouponCodeChange: (code: string) => void;
  onServerTimeSync: (serverTimeIso: string) => void;
  onSubmit: () => void;
  onCancelEdit: () => void;
  onReaddExpiredEdit: () => void;
}

interface SelectedOptionLine {
  id: string;
  name: string;
  image?: string;
  qty: number;
  linePoisha: number;
}

function getSelectedLines(
  config: ItemConfig,
  menu: MenuFixture,
): SelectedOptionLine[] {
  const lines: SelectedOptionLine[] = [];
  for (const group of menu.groups) {
    const selections = config[group.id];
    if (!selections) continue;
    for (const option of group.options) {
      const qty = selections[option.id] ?? 0;
      if (qty > 0) {
        lines.push({
          id: option.id,
          name: option.name,
          image: option.image,
          qty,
          linePoisha: option.pricePoisha * qty,
        });
      }
    }
  }
  return lines;
}

const DEBOUNCE_MS = 300;

function applyLocalPriceFallback(
  cartItems: Array<{ config: ItemConfig; quantity: number; status?: 'active' | 'expired' }>,
  couponCode: string | null,
  onServerTimeSync: (serverTimeIso: string) => void,
): PricingBreakdown | null {
  const fallback = previewPrice({ cartItems, couponCode });
  const body = fallback.body as {
    pricing?: PricingBreakdown;
    serverTime?: string;
  };
  if (body.serverTime) onServerTimeSync(body.serverTime);
  return body.pricing ?? null;
}

export function PricePreviewCard({
  menu,
  cartItems,
  builderConfig,
  builderQuantity,
  editingItemId,
  expiredWhileEditing,
  violations,
  stockResult,
  isSubmitting,
  couponCode,
  onCouponCodeChange,
  onServerTimeSync,
  onSubmit,
  onCancelEdit,
  onReaddExpiredEdit,
}: PricePreviewCardProps) {
  const [pricing, setPricing] = useState<PricingBreakdown | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const selectedLines = useMemo(
    () => getSelectedLines(builderConfig, menu),
    [builderConfig, menu],
  );
  const hasBuilderSelection = selectedLines.length > 0;
  const isBlocked =
    violations.length > 0 || !stockResult.isAvailable || isSubmitting;

  const activeCartOthersCount = useMemo(
    () =>
      cartItems.filter(
        (item) =>
          item.status === 'active' &&
          (editingItemId === null || item.id !== editingItemId),
      ).length,
    [cartItems, editingItemId],
  );

  const previewItems = useMemo(() => {
    const activeOthers = cartItems
      .filter(
        (item) =>
          item.status === 'active' &&
          (editingItemId === null || item.id !== editingItemId),
      )
      .map((item) => ({
        config: item.config,
        quantity: item.quantity,
        status: item.status,
      }));

    if (hasBuilderSelection || editingItemId !== null) {
      return [
        ...activeOthers,
        {
          config: builderConfig,
          quantity: builderQuantity,
          status: 'active' as const,
        },
      ];
    }

    return activeOthers;
  }, [cartItems, builderConfig, builderQuantity, editingItemId, hasBuilderSelection]);

  const fetchPricePreview = useCallback(async () => {
    if (previewItems.length === 0) {
      abortControllerRef.current?.abort();
      setPricing(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const requestId = ++requestSeqRef.current;
    setIsLoading(true);
    setError(null);

    try {
      const normalizedCoupon = couponCode.trim() || null;
      const response = await fetch('/api/price', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          cartItems: previewItems,
          couponCode: normalizedCoupon,
        }),
      });

      const contentType = response.headers?.get?.('content-type') ?? '';
      if (!import.meta.env.VITEST && !contentType.includes('application/json')) {
        // If browser SW missed /api/price (e.g. Shift+Reload or suspended SW returning HTML),
        // compute deterministically from the shared store so live browser pricing keeps working.
        if (requestId !== requestSeqRef.current) return;
        const pricingResult = applyLocalPriceFallback(
          previewItems,
          normalizedCoupon,
          onServerTimeSync,
        );
        if (pricingResult) setPricing(pricingResult);
        setIsLoading(false);
        return;
      }

      const data = (await response.json()) as {
        pricing?: PricingBreakdown;
        error?: string;
        serverTime?: string;
      };

      if (data.serverTime) onServerTimeSync(data.serverTime);
      if (requestId !== requestSeqRef.current) return;

      if (!response.ok || !data.pricing) {
        setError(
          data.error
            ? `${data.error} (Part C 15% simulation — click Retry)`
            : 'Failed to fetch price preview.',
        );
        setIsLoading(false);
        return;
      }

      setPricing(data.pricing);
      setIsLoading(false);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      if (requestId !== requestSeqRef.current) return;

      if (
        !import.meta.env.VITEST &&
        (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller)
      ) {
        const pricingResult = applyLocalPriceFallback(
          previewItems,
          couponCode.trim() || null,
          onServerTimeSync,
        );
        if (pricingResult) setPricing(pricingResult);
        setIsLoading(false);
        return;
      }

      setError('Unable to reach pricing service. Your selections are safe.');
      setIsLoading(false);
    }
  }, [previewItems, couponCode, onServerTimeSync]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchPricePreview();
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      abortControllerRef.current?.abort();
    };
  }, [fetchPricePreview]);

  return (
    <div className="space-y-4">
      {/* Configuration Status & Add to Cart Card (Screenshot 1 Top Right) */}
      <section
        aria-label="Configuration Status"
        className="rounded-2xl border border-[#e5e0d4] bg-white p-5 shadow-xs"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#171a16]">
            Configuration Status
          </h2>
          {isBlocked ? (
            <span className="rounded-full bg-[#fbf4e4] px-2.5 py-0.5 text-[11px] font-semibold text-[#7a5d1c]">
              {violations.length > 0
                ? `${violations.length} to complete`
                : 'Stock blocked'}
            </span>
          ) : (
            <span className="rounded-full bg-[#e6f0eb] px-2.5 py-0.5 text-[11px] font-semibold text-[#14452f]">
              Ready
            </span>
          )}
        </div>

        {expiredWhileEditing && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-amber-300 bg-[#fbf4e4] p-3 text-xs text-[#7a5d1c]"
          >
            <p className="font-semibold">
              Your reservation expired while editing.
            </p>
            <p className="mt-1">
              Unsaved selections are preserved. Re-add as a new reservation:
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isBlocked}
                onClick={onReaddExpiredEdit}
                className="rounded-xl bg-[#14452f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0e3423] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Re-add as New Item
              </button>
              <button
                type="button"
                onClick={onCancelEdit}
                className="rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-[#7a5d1c] hover:bg-amber-50"
              >
                Dismiss Edit
              </button>
            </div>
          </div>
        )}

        {violations.length > 0 && (
          <div
            role="alert"
            data-testid="rule-violations"
            className="mb-3 rounded-xl border border-[#edd9b3] bg-[#fdfaf2] p-3 text-xs text-[#6e5218]"
          >
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#8a6d2b]">
              Complete Your Plate ({violations.length})
            </p>
            <ul className="space-y-1">
              {violations.map((v) => (
                <li key={v.id} className="flex items-start gap-2">
                  <span className="mt-0.5 text-[#b5892e]">•</span>
                  <span>{v.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!stockResult.isAvailable && stockResult.shortageMessage && (
          <div
            role="alert"
            data-testid="stock-shortages"
            className="mb-3 rounded-xl border border-rose-200 bg-[#fdecec] p-3 text-xs font-semibold text-[#b42318]"
          >
            {stockResult.shortageMessage}
          </div>
        )}

        <div className="flex items-center gap-2">
          {editingItemId && !expiredWhileEditing && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-xl border border-[#e5e0d4] px-4 py-2.5 text-xs font-semibold text-[#6b6e66] hover:bg-[#f6f3eb]"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="button"
            disabled={isBlocked}
            aria-busy={isSubmitting}
            onClick={editingItemId && expiredWhileEditing ? onReaddExpiredEdit : onSubmit}
            className="w-full rounded-xl bg-[#14452f] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0e3423] disabled:cursor-not-allowed disabled:bg-[#dfd8c8] disabled:text-[#7c786e]"
          >
            {isSubmitting
              ? 'Saving...'
              : editingItemId
                ? expiredWhileEditing
                  ? 'Re-add as New Item'
                  : 'Save Changes'
                : 'Add to Cart'}
          </button>
        </div>
      </section>

      {/* Plate Price Preview Card (Screenshot 1 Second Right Card) */}
      <section
        aria-label="Price Preview"
        className="rounded-2xl border border-[#e5e0d4] bg-white p-5 shadow-xs"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#171a16]">
            Plate Price Preview
          </h2>
          {isLoading && (
            <span
              aria-live="polite"
              className="rounded-full bg-[#e6f0eb] px-2.5 py-0.5 text-[11px] font-semibold text-[#14452f]"
            >
              Updating price...
            </span>
          )}
        </div>

        <div
          data-testid="selected-configuration"
          className="mb-3 rounded-xl border border-[#efeae0] bg-[#faf8f3] p-3 text-xs"
        >
          {hasBuilderSelection ? (
            <ul className="space-y-1.5">
              <li className="flex justify-between text-[#6b6e66]">
                <span>
                  Base {builderQuantity > 1 ? `(×${builderQuantity})` : ''}
                </span>
                <span className="font-medium text-[#171a16]">
                  {formatPoishaAsBdt(menu.basePricePoisha * builderQuantity)}
                </span>
              </li>
              {selectedLines.map((line) => (
                <li
                  key={line.id}
                  className="flex items-center justify-between text-[#171a16]"
                >
                  <span className="flex items-center gap-2">
                    {line.image ? (
                      <img
                        src={line.image}
                        alt=""
                        aria-hidden="true"
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    ) : (
                      <span aria-hidden="true">🍽️</span>
                    )}
                    <span>
                      {line.name}
                      {line.qty > 1 ? ` x${line.qty}` : ''}
                      {builderQuantity > 1 ? ` (×${builderQuantity})` : ''}
                    </span>
                  </span>
                  <span className="font-medium">
                    {formatPoishaAsBdt(line.linePoisha * builderQuantity)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[#6b6e66]">
              Select options to see your itemized plate breakdown.
            </p>
          )}

          {activeCartOthersCount > 0 && (
            <div className="mt-2 border-t border-[#e5e0d4] pt-2 text-[11px] font-semibold text-[#14452f]">
              + {activeCartOthersCount} reserved item(s) currently in cart
            </div>
          )}
        </div>

        <div className="mb-3">
          <label
            htmlFor="coupon-input"
            className="mb-1 block text-xs font-medium text-[#6b6e66]"
          >
            Promo / Coupon Code
          </label>
          <div className="flex gap-2">
            <input
              id="coupon-input"
              type="text"
              value={couponCode}
              onChange={(e) => onCouponCodeChange(e.target.value)}
              placeholder="e.g. MORNING15"
              className="w-full rounded-xl border border-[#e5e0d4] bg-white px-3 py-1.5 text-sm text-[#171a16] focus:border-[#14452f] focus:outline-none"
            />
            {couponCode && (
              <button
                type="button"
                onClick={() => onCouponCodeChange('')}
                className="rounded-xl border border-[#e5e0d4] px-2.5 py-1.5 text-xs font-medium text-[#6b6e66] hover:bg-[#f6f3eb]"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="price-error"
            className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-[#fdecec] p-3 text-xs text-[#b42318]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchPricePreview()}
              className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-[#b42318] hover:bg-rose-50"
            >
              Retry
            </button>
          </div>
        )}

        {pricing ? (
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between text-[#6b6e66]">
              <dt>Subtotal</dt>
              <dd data-testid="preview-subtotal" className="font-medium text-[#171a16]">
                {formatPoishaAsBdt(pricing.subtotalPoisha)} BDT
              </dd>
            </div>

            {pricing.appliedPromo && (
              <div className="flex justify-between text-[#14452f]">
                <dt>
                  Discount ({pricing.appliedPromo.code ?? pricing.appliedPromo.id})
                </dt>
                <dd data-testid="preview-discount" className="font-semibold">
                  -{formatPoishaAsBdt(pricing.appliedPromo.discountPoisha)} BDT
                </dd>
              </div>
            )}

            {pricing.rejectedCoupons.map((rejected) => (
              <div
                key={rejected.code}
                data-testid="rejected-coupon"
                className="rounded-xl bg-[#fbf4e4] px-2.5 py-1.5 text-xs text-[#7a5d1c]"
              >
                Coupon <strong>{rejected.code}</strong>: {rejected.reason}
              </div>
            ))}

            <div className="flex justify-between text-[#6b6e66]">
              <dt>VAT (5%)</dt>
              <dd data-testid="preview-vat" className="font-medium text-[#171a16]">
                {formatPoishaAsBdt(pricing.vatPoisha)} BDT
              </dd>
            </div>

            <div className="flex items-baseline justify-between border-t border-[#efeae0] pt-2.5">
              <dt className="text-sm font-bold text-[#171a16]">Payable</dt>
              <dd
                data-testid="preview-payable"
                className="text-xl font-bold text-[#14452f]"
              >
                {formatWholeBdt(pricing.payableBdt)} BDT
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-[#6b6e66]">
            Select options or add items to preview server pricing.
          </p>
        )}
      </section>
    </div>
  );
}
