import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CartItemReservation,
  ItemConfig,
  PricingBreakdown,
} from '../types/domain';
import { formatPoishaAsBdt, formatWholeBdt } from '../utils/money';

interface PricePreviewCardProps {
  cartItems: CartItemReservation[];
  builderConfig: ItemConfig;
  builderQuantity: number;
  editingItemId: string | null;
  couponCode: string;
  onCouponCodeChange: (code: string) => void;
  onServerTimeSync: (serverTimeIso: string) => void;
}

function hasAnySelection(config: ItemConfig): boolean {
  for (const selections of Object.values(config)) {
    if (!selections) continue;
    for (const qty of Object.values(selections)) {
      if (qty > 0) return true;
    }
  }
  return false;
}

const DEBOUNCE_MS = 300;

export function PricePreviewCard({
  cartItems,
  builderConfig,
  builderQuantity,
  editingItemId,
  couponCode,
  onCouponCodeChange,
  onServerTimeSync,
}: PricePreviewCardProps) {
  const [pricing, setPricing] = useState<PricingBreakdown | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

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

    if (hasAnySelection(builderConfig) || editingItemId !== null) {
      return [
        ...activeOthers,
        { config: builderConfig, quantity: builderQuantity, status: 'active' as const },
      ];
    }

    return activeOthers;
  }, [cartItems, builderConfig, builderQuantity, editingItemId]);

  const fetchPricePreview = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const requestId = ++requestSeqRef.current;
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/price', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          cartItems: previewItems,
          couponCode: couponCode.trim() || null,
        }),
      });

      const data = (await response.json()) as {
        pricing?: PricingBreakdown;
        error?: string;
        serverTime?: string;
      };

      if (data.serverTime) {
        onServerTimeSync(data.serverTime);
      }

      if (requestId !== requestSeqRef.current) {
        return;
      }

      if (!response.ok || !data.pricing) {
        setError(data.error ?? 'Failed to fetch price preview.');
        setIsLoading(false);
        return;
      }

      setPricing(data.pricing);
      setIsLoading(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (requestId !== requestSeqRef.current) {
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
    <section
      aria-label="Price Preview"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">Price Preview</h2>
        {isLoading && (
          <span className="text-xs font-medium text-indigo-600">
            Calculating...
          </span>
        )}
      </div>

      <div className="mb-4">
        <label
          htmlFor="coupon-input"
          className="mb-1 block text-xs font-medium text-slate-600"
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
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          {couponCode && (
            <button
              type="button"
              onClick={() => onCouponCodeChange('')}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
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
          className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchPricePreview()}
            className="shrink-0 rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {pricing ? (
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>Subtotal</dt>
            <dd data-testid="preview-subtotal" className="font-medium text-slate-900">
              {formatPoishaAsBdt(pricing.subtotalPoisha)} BDT
            </dd>
          </div>

          {pricing.appliedPromo && (
            <div className="flex justify-between text-emerald-700">
              <dt>
                Discount ({pricing.appliedPromo.code ?? pricing.appliedPromo.id})
              </dt>
              <dd data-testid="preview-discount" className="font-medium">
                -{formatPoishaAsBdt(pricing.appliedPromo.discountPoisha)} BDT
              </dd>
            </div>
          )}

          {pricing.rejectedCoupons.map((rejected) => (
            <div
              key={rejected.code}
              data-testid="rejected-coupon"
              className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800"
            >
              Coupon <strong>{rejected.code}</strong>: {rejected.reason}
            </div>
          ))}

          <div className="flex justify-between text-slate-600">
            <dt>VAT (5%)</dt>
            <dd data-testid="preview-vat" className="font-medium text-slate-900">
              {formatPoishaAsBdt(pricing.vatPoisha)} BDT
            </dd>
          </div>

          <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-bold text-slate-900">
            <dt>Payable</dt>
            <dd data-testid="preview-payable">
              {formatWholeBdt(pricing.payableBdt)} BDT
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-slate-500">
          Select options or add items to preview pricing.
        </p>
      )}
    </section>
  );
}
