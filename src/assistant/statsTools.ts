import type { MenuFixture, OptionId, StoredOrder } from '../types/domain';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function toDhakaDateString(isoTimestamp: string): string | null {
  const epochMs = Date.parse(isoTimestamp);
  if (Number.isNaN(epochMs)) return null;
  const dhakaDate = new Date(epochMs + DHAKA_OFFSET_MS);
  const year = dhakaDate.getUTCFullYear();
  const month = String(dhakaDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dhakaDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTotalOrders(orders: StoredOrder[]): { totalOrders: number } {
  return { totalOrders: orders.length };
}

export function getTotalRevenue(orders: StoredOrder[]): {
  totalRevenueBdt: number;
} {
  const totalRevenueBdt = orders.reduce(
    (sum, order) => sum + order.pricing.payableBdt,
    0,
  );
  return { totalRevenueBdt };
}

export function getBestSellingOption(
  orders: StoredOrder[],
  menu: MenuFixture,
): { optionId: OptionId | null; name: string | null; totalUnits: number } {
  const optionNames: Record<OptionId, string> = {};
  const orderedIds: OptionId[] = [];

  for (const group of menu.groups) {
    for (const option of group.options) {
      optionNames[option.id] = option.name;
      orderedIds.push(option.id);
    }
  }

  const totalsByOption: Record<OptionId, number> = {};
  for (const order of orders) {
    for (const line of order.lines) {
      for (const [optionId, optionQty] of Object.entries(line.options)) {
        if (optionQty <= 0) continue;
        totalsByOption[optionId] =
          (totalsByOption[optionId] ?? 0) + line.qty * optionQty;
      }
    }
  }

  let bestOptionId: OptionId | null = null;
  let bestUnits = 0;

  for (const optionId of orderedIds) {
    const units = totalsByOption[optionId] ?? 0;
    if (units > bestUnits) {
      bestUnits = units;
      bestOptionId = optionId;
    }
  }

  for (const [optionId, units] of Object.entries(totalsByOption)) {
    if (units > bestUnits) {
      bestUnits = units;
      bestOptionId = optionId;
    }
  }

  return {
    optionId: bestOptionId,
    name: bestOptionId ? (optionNames[bestOptionId] ?? bestOptionId) : null,
    totalUnits: bestUnits,
  };
}

export function getRevenueByPaymentMethod(orders: StoredOrder[]): {
  card: number;
  bkash: number;
  cash: number;
} {
  const breakdown = { card: 0, bkash: 0, cash: 0 };

  for (const order of orders) {
    if (
      order.paymentMethod === 'card' ||
      order.paymentMethod === 'bkash' ||
      order.paymentMethod === 'cash'
    ) {
      breakdown[order.paymentMethod] += order.pricing.payableBdt;
    }
  }

  return breakdown;
}

export function getAverageOrderValue(orders: StoredOrder[]): {
  averageOrderValueBdt: number;
} {
  if (orders.length === 0) {
    return { averageOrderValueBdt: 0 };
  }
  const { totalRevenueBdt } = getTotalRevenue(orders);
  const averageOrderValueBdt =
    Math.round((totalRevenueBdt / orders.length) * 100) / 100;
  return { averageOrderValueBdt };
}

export function getCouponUsageCount(
  orders: StoredOrder[],
  couponCode: string,
): { count: number } {
  const normalizedTarget = couponCode.trim().toUpperCase();
  if (!normalizedTarget) {
    return { count: 0 };
  }

  let count = 0;
  for (const order of orders) {
    const applied = order.pricing.appliedPromo;
    if (!applied || applied.discountPoisha <= 0) continue;

    const codeMatch = applied.code?.toUpperCase() === normalizedTarget;
    const idMatch = applied.id.toUpperCase() === normalizedTarget;
    if (codeMatch || idMatch) {
      count += 1;
    }
  }

  return { count };
}

export function getOrdersByDate(
  orders: StoredOrder[],
  date: string,
): { date: string; orderCount: number; revenueBdt: number } {
  const targetDate = date.trim();
  let orderCount = 0;
  let revenueBdt = 0;

  for (const order of orders) {
    if (toDhakaDateString(order.createdAt) === targetDate) {
      orderCount += 1;
      revenueBdt += order.pricing.payableBdt;
    }
  }

  return { date: targetDate, orderCount, revenueBdt };
}
