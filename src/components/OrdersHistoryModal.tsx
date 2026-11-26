import { useEffect } from 'react';
import type { MenuFixture, OptionId, StoredOrder } from '../types/domain';
import { formatPoishaAsBdt, formatWholeBdt } from '../utils/money';
import { downloadOrdersJson } from '../utils/ordersExport';

interface OrdersHistoryModalProps {
  isOpen: boolean;
  orders: StoredOrder[];
  menu: MenuFixture;
  serverNowMs: number;
  onClose: () => void;
}

function buildOptionNameMap(menu: MenuFixture): Record<OptionId, string> {
  const map: Record<OptionId, string> = {};
  for (const group of menu.groups) {
    for (const option of group.options) {
      map[option.id] = option.name;
    }
  }
  return map;
}

function formatDhakaTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function OrdersHistoryModal({
  isOpen,
  orders,
  menu,
  serverNowMs,
  onClose,
}: OrdersHistoryModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const optionNames = buildOptionNameMap(menu);
  const orderedLatestFirst = [...orders].reverse();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order History"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Stored Orders ({orders.length})
            </h2>
            <p className="text-xs text-slate-500">
              Seed orders and completed checkouts priced in Asia/Dhaka time
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadOrdersJson(orders, new Date(serverNowMs).toISOString())
              }
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Download orders.json
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {orderedLatestFirst.map((order) => (
            <article
              key={order.id}
              data-testid={`stored-order-${order.id}`}
              className="rounded-lg border border-slate-200 bg-slate-50/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {order.id}
                  </span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium uppercase text-slate-700">
                    {order.paymentMethod}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatDhakaTimestamp(order.createdAt)} BDT
                  </span>
                </div>

                <div className="text-sm font-bold text-emerald-700">
                  Payable: {formatWholeBdt(order.pricing.payableBdt)} BDT
                </div>
              </div>

              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                {order.lines.map((line, idx) => {
                  const optionSummary = Object.entries(line.options)
                    .filter(([, qty]) => qty > 0)
                    .map(([optId, qty]) => `${qty}x ${optionNames[optId] ?? optId}`)
                    .join(', ');

                  return (
                    <li
                      key={`${order.id}-line-${idx}`}
                      className="flex flex-wrap justify-between gap-2"
                    >
                      <span>
                        <strong>{line.qty}x</strong> {optionSummary}
                      </span>
                      <span className="font-medium text-slate-900">
                        {formatPoishaAsBdt(line.lineTotalPoisha)} BDT (
                        {formatPoishaAsBdt(line.unitPricePoisha)}/ea)
                      </span>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200/80 pt-2.5 text-xs text-slate-600">
                <span>
                  Subtotal: {formatPoishaAsBdt(order.pricing.subtotalPoisha)} BDT
                </span>
                {order.pricing.appliedPromo && (
                  <span className="font-medium text-emerald-700">
                    Applied:{' '}
                    {order.pricing.appliedPromo.code ??
                      order.pricing.appliedPromo.id}{' '}
                    (-{formatPoishaAsBdt(order.pricing.appliedPromo.discountPoisha)}{' '}
                    BDT)
                  </span>
                )}
                {order.pricing.rejectedCoupons.map((rejected) => (
                  <span
                    key={`${order.id}-rej-${rejected.code}`}
                    className="font-medium text-amber-700"
                  >
                    Rejected {rejected.code}: {rejected.reason}
                  </span>
                ))}
                <span>VAT: {formatPoishaAsBdt(order.pricing.vatPoisha)} BDT</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
