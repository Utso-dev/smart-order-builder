import type {
  CartItemReservation,
  ItemConfig,
  MenuFixture,
  OptionId,
  OptionItem,
  PricingBreakdown,
  PromoConfig,
} from '../types/domain';

export type PriceableCartItem = Pick<CartItemReservation, 'config' | 'quantity'> & {
  status?: CartItemReservation['status'];
};

export interface UnitPriceBreakdown {
  unitSubtotalPoisha: number;
  extrasDiscountPoisha: number;
  comboDiscountPoisha: number;
  unitPricePoisha: number;
}

const VAT_PERCENT = 5;
const COMBO_DISCOUNT_PERCENT = 10;
const COMBO_MIN_EGGS = 4;
const COMBO_MIN_PROTEIN = 2;
const EXTRAS_DEAL_GROUP_SIZE = 3;
const DHAKA_UTC_OFFSET_HOURS = 6;

/**
 * Deterministic half-up rounding helper (`Math.floor(num + 0.5)` for positive numbers).
 */
export function roundHalfUp(num: number): number {
  return num >= 0 ? Math.floor(num + 0.5) : -Math.floor(-num + 0.5);
}

function percentOfPoisha(amountPoisha: number, percent: number): number {
  return Math.floor((amountPoisha * percent + 50) / 100);
}

function buildOptionMap(menu: MenuFixture): Record<OptionId, OptionItem> {
  const optionMap: Record<OptionId, OptionItem> = {};
  for (const group of menu.groups) {
    for (const option of group.options) {
      optionMap[option.id] = option;
    }
  }
  return optionMap;
}

function getDhakaHour(serverTimeIso: string): number | null {
  const parsed = new Date(serverTimeIso);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  // Asia/Dhaka is permanently UTC+6 without daylight saving time.
  return (parsed.getUTCHours() + DHAKA_UTC_OFFSET_HOURS) % 24;
}

/**
 * Computes single-unit pricing for a configured item across Steps 1–3:
 * base + options, P2 Extras deal (every 3rd cheapest extra free), and P1 Combo (10% off).
 */
export function priceItemUnit(
  config: ItemConfig,
  menu: MenuFixture,
  optionMap: Record<OptionId, OptionItem> = buildOptionMap(menu),
): UnitPriceBreakdown {
  let optionsPoisha = 0;
  let totalEggUnits = 0;
  let totalProteinUnits = 0;
  const extraUnitPrices: number[] = [];

  for (const group of menu.groups) {
    const groupSelections = config[group.id] ?? {};
    for (const [optionId, rawQty] of Object.entries(groupSelections)) {
      if (rawQty <= 0) continue;
      const option = optionMap[optionId];
      if (!option) continue;

      optionsPoisha += option.pricePoisha * rawQty;

      if (group.id === 'eggs') {
        totalEggUnits += rawQty;
      } else if (group.id === 'protein') {
        totalProteinUnits += rawQty;
      } else if (group.id === 'extras') {
        for (let i = 0; i < rawQty; i += 1) {
          extraUnitPrices.push(option.pricePoisha);
        }
      }
    }
  }

  // Step 1: unitSubtotal
  const unitSubtotalPoisha = menu.basePricePoisha + optionsPoisha;

  // Step 2: P2 Extras deal (per unit) — subtract cheapest extras for every 3 extra units
  const freeExtrasCount = Math.floor(extraUnitPrices.length / EXTRAS_DEAL_GROUP_SIZE);
  let extrasDiscountPoisha = 0;
  if (freeExtrasCount > 0) {
    extraUnitPrices.sort((a, b) => a - b);
    for (let i = 0; i < freeExtrasCount; i += 1) {
      extrasDiscountPoisha += extraUnitPrices[i];
    }
  }
  const afterExtrasPoisha = unitSubtotalPoisha - extrasDiscountPoisha;

  // Step 3: P1 Combo (per unit) — 10% off Step 2 amount if eggs >= 4 and protein >= 2
  const comboEligible =
    totalEggUnits >= COMBO_MIN_EGGS && totalProteinUnits >= COMBO_MIN_PROTEIN;
  const comboDiscountPoisha = comboEligible
    ? percentOfPoisha(afterExtrasPoisha, COMBO_DISCOUNT_PERCENT)
    : 0;

  const unitPricePoisha = afterExtrasPoisha - comboDiscountPoisha;

  return {
    unitSubtotalPoisha,
    extrasDiscountPoisha,
    comboDiscountPoisha,
    unitPricePoisha,
  };
}

/**
 * Prices the full cart in integer poisha across Steps 1–6, applying cart promos
 * (C1 vs C2) and 5% VAT rounded half-up, returning payable BDT as a whole integer.
 */
export function priceCart(
  cartItems: PriceableCartItem[],
  menu: MenuFixture,
  promos: PromoConfig,
  serverTimeIso: string,
  couponCode?: string | null,
): PricingBreakdown {
  const optionMap = buildOptionMap(menu);

  // Step 4: lineTotal and cartSubtotal
  let subtotalPoisha = 0;
  for (const item of cartItems) {
    if (item.status === 'expired' || item.quantity <= 0) continue;
    const { unitPricePoisha } = priceItemUnit(item.config, menu, optionMap);
    subtotalPoisha += unitPricePoisha * item.quantity;
  }

  // Step 5: Cart Discount (C1 vs C2; pick larger, tie goes to C1)
  const rejectedCoupons: Array<{ code: string; reason: string }> = [];
  const trimmedCoupon = couponCode?.trim() ?? '';

  const c1Eligible = subtotalPoisha >= promos.c1.minSubtotalPoisha;
  const c1DiscountPoisha = c1Eligible ? promos.c1.discountPoisha : 0;

  let c2Eligible = false;
  let c2DiscountPoisha = 0;

  if (trimmedCoupon.length > 0) {
    if (trimmedCoupon.toUpperCase() === promos.c2.code.toUpperCase()) {
      const dhakaHour = getDhakaHour(serverTimeIso);
      if (dhakaHour !== null && dhakaHour < promos.c2.cutoffHourDhaka) {
        c2Eligible = true;
        const uncappedDiscount = percentOfPoisha(
          subtotalPoisha,
          promos.c2.discountPercent,
        );
        c2DiscountPoisha = Math.min(uncappedDiscount, promos.c2.maxDiscountPoisha);
      } else {
        rejectedCoupons.push({
          code: promos.c2.code,
          reason: `Valid only before ${String(promos.c2.cutoffHourDhaka).padStart(2, '0')}:00 Asia/Dhaka`,
        });
      }
    } else {
      rejectedCoupons.push({
        code: trimmedCoupon,
        reason: 'Invalid coupon code',
      });
    }
  }

  let appliedPromo: PricingBreakdown['appliedPromo'] = null;
  if (c1Eligible && (!c2Eligible || c1DiscountPoisha >= c2DiscountPoisha)) {
    if (c1DiscountPoisha > 0) {
      appliedPromo = {
        id: promos.c1.id,
        discountPoisha: c1DiscountPoisha,
      };
    }
  } else if (c2Eligible && c2DiscountPoisha > 0) {
    appliedPromo = {
      id: promos.c2.id,
      code: promos.c2.code,
      discountPoisha: c2DiscountPoisha,
    };
  }

  const discountPoisha = appliedPromo?.discountPoisha ?? 0;
  const discountedSubtotalPoisha = subtotalPoisha - discountPoisha;

  // Step 6: 5% VAT (half-up to nearest poisha) and whole-BDT payable (half-up)
  const vatPoisha = percentOfPoisha(discountedSubtotalPoisha, VAT_PERCENT);
  const payableBdt = roundHalfUp((discountedSubtotalPoisha + vatPoisha) / 100);

  return {
    subtotalPoisha,
    appliedPromo,
    rejectedCoupons,
    discountPoisha,
    discountedSubtotalPoisha,
    vatPoisha,
    payableBdt,
  };
}
