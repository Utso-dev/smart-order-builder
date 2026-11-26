import {
  getAverageOrderValue,
  getCouponUsageCount,
  getRevenueByPaymentMethod,
  getTotalOrders,
  getTotalRevenue,
} from '../assistant/statsTools';
import type { StoredOrder } from '../types/domain';
import { formatPoishaAsBdt, formatWholeBdt } from '../utils/money';
import { downloadOrdersJson } from '../utils/ordersExport';

interface OrdersPageProps {
  orders: StoredOrder[];
  serverNowMs: number;
}

function formatDhakaDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

function formatRejectedCouponLabel(code: string, reason: string): string {
  if (reason.toLowerCase().includes('11:00')) {
    return `${code} (AFTER_CUTOFF)`;
  }
  return `${code} (${reason})`;
}

export function OrdersPage({ orders, serverNowMs }: OrdersPageProps) {
  const orderedLatestFirst = [...orders].reverse();

  const { totalOrders } = getTotalOrders(orders);
  const { totalRevenueBdt } = getTotalRevenue(orders);
  const { averageOrderValueBdt } = getAverageOrderValue(orders);
  const { count: morningApplied } = getCouponUsageCount(orders, 'MORNING15');
  const rejectedCount = orders.filter((o) =>
    o.pricing.rejectedCoupons.some((r) => r.code === 'MORNING15'),
  ).length;

  const byMethod = getRevenueByPaymentMethod(orders);
  const methodCounts = orders.reduce(
    (acc, order) => {
      acc[order.paymentMethod] += 1;
      return acc;
    },
    { card: 0, bkash: 0, cash: 0 },
  );
  const revSum = Math.max(1, byMethod.card + byMethod.bkash + byMethod.cash);
  const cardPct = Math.round((byMethod.card / revSum) * 100);
  const bkashPct = Math.round((byMethod.bkash / revSum) * 100);
  const cashPct = Math.max(0, 100 - cardPct - bkashPct);

  return (
    <section aria-label="Order History" className="space-y-4">
      {/* 4 KPI Summary Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] px-5 py-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6b6e66]">
            Total Orders
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#171a16]">
            {totalOrders}
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] px-5 py-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6b6e66]">
            Total Revenue
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#171a16]">
            {formatPoishaAsBdt(totalRevenueBdt * 100)}{' '}
            <span className="text-xs font-medium text-[#6b6e66]">BDT</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] px-5 py-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6b6e66]">
            Average Order Value
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#171a16]">
            {averageOrderValueBdt.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            <span className="text-xs font-medium text-[#6b6e66]">BDT</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] px-5 py-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6b6e66]">
            MORNING15 Applied
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#171a16]">
            {morningApplied}{' '}
            <span className="text-xs font-normal text-[#6b6e66]">
              ({rejectedCount} rejected)
            </span>
          </div>
        </div>
      </div>

      {/* Revenue by Payment Method Bar */}
      <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] px-5 py-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#171a16]">
            Revenue by Payment Method
          </span>
          <div className="flex flex-wrap items-center gap-4 text-[#6b6e66]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#14452f]" />
              Card {cardPct}% ({methodCounts.card})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#d6ae29]" />
              bKash {bkashPct}% ({methodCounts.bkash})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#d9532f]" />
              Cash {cashPct}% ({methodCounts.cash})
            </span>
          </div>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#efeae0]">
          <div className="bg-[#14452f]" style={{ width: `${cardPct}%` }} />
          <div className="bg-[#d6ae29]" style={{ width: `${bkashPct}%` }} />
          <div className="bg-[#d9532f]" style={{ width: `${cashPct}%` }} />
        </div>
      </div>

      {/* Persisted Orders Table */}
      <div className="rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-[#171a16]">
              Orders ({totalOrders})
            </h1>
            <p className="mt-0.5 text-xs text-[#6b6e66]">
              Persisted JSON ledger (seed orders priced at historical timestamps + live checkouts)
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              downloadOrdersJson(orders, new Date(serverNowMs).toISOString())
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e0d4] bg-white px-3.5 py-2 text-xs font-semibold text-[#171a16] hover:bg-[#f6f3eb]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5 text-[#6b6e66]"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" x2="12" y1="15" y2="3" />
            </svg>
            <span>Download orders.json</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e5e0d4] text-[10px] font-semibold uppercase tracking-wider text-[#6b6e66]">
                <th className="py-2.5 pr-4">Order ID</th>
                <th className="py-2.5 pr-4">Date (Asia/Dhaka)</th>
                <th className="py-2.5 pr-4">Payment</th>
                <th className="py-2.5 pr-4">Coupon</th>
                <th className="py-2.5 pl-4 text-right">Subtotal</th>
                <th className="py-2.5 pl-4 text-right">VAT</th>
                <th className="py-2.5 pl-4 text-right">Payable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efeae0]">
              {orderedLatestFirst.map((order) => (
                <tr
                  key={order.id}
                  data-testid={`stored-order-${order.id}`}
                  className="hover:bg-white/60"
                >
                  <td className="py-3.5 pr-4 font-bold text-[#171a16]">
                    {order.id}
                  </td>
                  <td className="py-3.5 pr-4 font-mono text-[11px] text-[#6b6e66]">
                    {formatDhakaDateTime(order.createdAt)}
                  </td>
                  <td className="py-3.5 pr-4">
                    <span className="rounded-md border border-[#e5e0d4] bg-[#f4efe4] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#6b6e66]">
                      {order.paymentMethod}
                    </span>
                  </td>
                  <td className="py-3.5 pr-4">
                    {order.pricing.appliedPromo ? (
                      <span className="rounded-full bg-[#e6f0eb] px-2.5 py-0.5 text-[11px] font-semibold text-[#14452f]">
                        {order.pricing.appliedPromo.code ??
                          order.pricing.appliedPromo.id}{' '}
                        applied
                      </span>
                    ) : order.pricing.rejectedCoupons.length > 0 ? (
                      <span
                        title={order.pricing.rejectedCoupons[0].reason}
                        className="rounded-full bg-[#fbf4e4] px-2.5 py-0.5 text-[11px] font-semibold text-[#7a5d1c]"
                      >
                        {formatRejectedCouponLabel(
                          order.pricing.rejectedCoupons[0].code,
                          order.pricing.rejectedCoupons[0].reason,
                        )}
                      </span>
                    ) : (
                      <span className="text-[#9e9b91]">—</span>
                    )}
                  </td>
                  <td className="py-3.5 pl-4 text-right text-[#4a4c56]">
                    {formatPoishaAsBdt(order.pricing.subtotalPoisha)} BDT
                  </td>
                  <td className="py-3.5 pl-4 text-right text-[#6b6e66]">
                    {formatPoishaAsBdt(order.pricing.vatPoisha)} BDT
                  </td>
                  <td className="py-3.5 pl-4 text-right font-bold text-[#171a16]">
                    {formatWholeBdt(order.pricing.payableBdt)} BDT
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
