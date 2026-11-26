import { describe, expect, it } from 'vitest';
import {
  getBestSellingOption,
  getCouponUsageCount,
  getRevenueByPaymentMethod,
  getTotalRevenue,
} from '../assistant/statsTools';
import { priceCart, priceItemUnit } from '../engines/pricingEngine';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
import { MENU_FIXTURE, PROMO_CONFIG } from '../mocks/menuFixture';
import { getOrders } from '../mocks/serverStore';
import type { ItemConfig, StoredOrder } from '../types/domain';

const configA: ItemConfig = {
  bread: { toast: 1 },
  eggs: { scrambled: 2 },
  protein: { sausage: 1 },
  extras: {},
  sauce: { ketchup: 1 },
};

const configB: ItemConfig = {
  bread: { croissant: 1 },
  eggs: { omelette: 2, fried: 2 },
  protein: { sausage: 1, bacon: 1 },
  extras: { hashbrown: 1, mushroom: 1 },
  sauce: { hollandaise: 1 },
};

const configC: ItemConfig = {
  bread: { paratha: 1 },
  eggs: { fried: 2 },
  protein: { tofu: 1 },
  extras: { cheese: 2, beans: 1, mushroom: 1 },
  sauce: { chili: 1 },
};

describe('Section 10 ANSWERS.md Computed Verification (Q1-Q8)', () => {
  it('computes and prints exact verified answers for Q1 through Q8', () => {
    // Q1: Max number of item C from empty cart & limiting ingredient
    let maxC = 0;
    let limitingCheck = evaluateStock(
      MENU_FIXTURE.initialStock,
      [],
      configC,
      1,
      MENU_FIXTURE.groups,
    );
    for (let qty = 1; qty <= 10; qty += 1) {
      const check = evaluateStock(
        MENU_FIXTURE.initialStock,
        [],
        configC,
        qty,
        MENU_FIXTURE.groups,
      );
      if (check.isAvailable) {
        maxC = qty;
      } else {
        limitingCheck = check;
        break;
      }
    }

    // Q2: Cheapest valid configuration & unit price across valid group selections
    // Bread min 1 (toast 0), Eggs min 2 (fried 3000 x2 = 6000), Protein min 1 (tofu 5000), Extras min 0, Sauce min 0
    const cheapestConfig: ItemConfig = {
      bread: { toast: 1 },
      eggs: { fried: 2 },
      protein: { tofu: 1 },
      extras: {},
      sauce: {},
    };
    expect(
      validate(cheapestConfig, MENU_FIXTURE.groups, MENU_FIXTURE.rules),
    ).toEqual([]);
    const q2Price = priceItemUnit(cheapestConfig, MENU_FIXTURE);

    // Q3: Cart = A x3 at 10:30 Asia/Dhaka and at 11:30 Asia/Dhaka (no coupon vs MORNING15)
    const q3At1030WithCoupon = priceCart(
      [{ config: configA, quantity: 3 }],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-26T10:30:00+06:00',
      'MORNING15',
    );
    const q3At1030NoCoupon = priceCart(
      [{ config: configA, quantity: 3 }],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-26T10:30:00+06:00',
      null,
    );
    const q3At1130WithCoupon = priceCart(
      [{ config: configA, quantity: 3 }],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-26T11:30:00+06:00',
      'MORNING15',
    );

    // Q4: After TC-10 (B edited to Omelette x1 + Fried x3, plus C x2) at 11:30
    const editedB: ItemConfig = {
      ...configB,
      eggs: { omelette: 1, fried: 3 },
    };
    const q4At1130 = priceCart(
      [
        { config: editedB, quantity: 1 },
        { config: configC, quantity: 2 },
      ],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-26T11:30:00+06:00',
      'MORNING15',
    );

    // Q5-Q8: Seed orders
    const seedOrders = (getOrders().body as { orders: StoredOrder[] }).orders;
    const q5PerOrder = seedOrders.map((o) => ({
      id: o.id,
      payableBdt: o.pricing.payableBdt,
      subtotalPoisha: o.pricing.subtotalPoisha,
      discountPoisha: o.pricing.discountPoisha,
      vatPoisha: o.pricing.vatPoisha,
      appliedPromo: o.pricing.appliedPromo,
      rejectedCoupons: o.pricing.rejectedCoupons,
    }));
    const q5Total = getTotalRevenue(seedOrders);
    const q6Best = getBestSellingOption(seedOrders, MENU_FIXTURE);
    const q7ByPayment = getRevenueByPaymentMethod(seedOrders);
    const q8Coupon = getCouponUsageCount(seedOrders, 'MORNING15');

    console.log(
      JSON.stringify(
        {
          Q1: { maxC, blockedAtNextQty: limitingCheck.shortageMessage },
          Q2: {
            config: cheapestConfig,
            unitPricePoisha: q2Price.unitPricePoisha,
          },
          Q3: {
            at1030WithMorning15: q3At1030WithCoupon,
            at1030NoCoupon: q3At1030NoCoupon,
            at1130WithMorning15: q3At1130WithCoupon,
          },
          Q4: q4At1130,
          Q5: { perOrder: q5PerOrder, totalRevenueBdt: q5Total.totalRevenueBdt },
          Q6: q6Best,
          Q7: q7ByPayment,
          Q8: { appliedCount: q8Coupon.count, ordersWithCouponCode: seedOrders.filter((o) => o.couponCode === 'MORNING15').map((o) => ({ id: o.id, createdAt: o.createdAt, appliedPromo: o.pricing.appliedPromo, rejectedCoupons: o.pricing.rejectedCoupons })) },
        },
        null,
        2,
      ),
    );

    expect(maxC).toBe(2);
    expect(q2Price.unitPricePoisha).toBe(36000);
    expect(seedOrders).toHaveLength(6);
  });
});
