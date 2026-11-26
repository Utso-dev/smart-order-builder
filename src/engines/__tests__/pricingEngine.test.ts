import { MENU_FIXTURE, PROMO_CONFIG } from '../../mocks/menuFixture';
import type { ItemConfig, PromoConfig } from '../../types/domain';
import { priceCart, priceItemUnit, roundHalfUp } from '../pricingEngine';

// Config A: Toast(0) + 2x Scrambled(7000) + Sausage(6000) + Ketchup(0) + Base(25000) = 38000 (380.00 BDT)
const configA: ItemConfig = {
  bread: { toast: 1 },
  eggs: { scrambled: 2 },
  protein: { sausage: 1 },
  extras: {},
  sauce: { ketchup: 1 },
};

// Config B: Croissant(6000) + 2x Omelette(14000) + 2x Fried(6000) + Sausage(6000) + Bacon(9000)
//         + Hashbrown(4000) + Mushroom(3000) + Hollandaise(2500) + Base(25000) = 75500
//         P1 Combo (4 eggs, 2 protein): 10% off 75500 = 7550 -> 67950 (679.50 BDT)
const configB: ItemConfig = {
  bread: { croissant: 1 },
  eggs: { omelette: 2, fried: 2 },
  protein: { sausage: 1, bacon: 1 },
  extras: { hashbrown: 1, mushroom: 1 },
  sauce: { hollandaise: 1 },
};

// Config C: Paratha(2000) + 2x Fried(6000) + Tofu(5000) + 2x Cheese(7000) + Beans(2500)
//         + Mushroom(3000) + Chili(1000) + Base(25000) = 51500
//         P2 Extras deal (4 extra units -> cheapest 1 = Beans 2500 free): 51500 - 2500 = 49000 (490.00 BDT)
const configC: ItemConfig = {
  bread: { paratha: 1 },
  eggs: { fried: 2 },
  protein: { tofu: 1 },
  extras: { cheese: 2, beans: 1, mushroom: 1 },
  sauce: { chili: 1 },
};

describe('pricingEngine (TC-05 to TC-07)', () => {
  it('roundHalfUp rounds .5 up deterministically', () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(7547.5)).toBe(7548);
    expect(roundHalfUp(7797.5)).toBe(7798);
    expect(roundHalfUp(1584.98)).toBe(1585);
    expect(roundHalfUp(1637.48)).toBe(1637);
  });

  it('TC-05: computes per-unit prices for A = 380.00, B = 679.50 (P1), and C = 490.00 (P2)', () => {
    const unitA = priceItemUnit(configA, MENU_FIXTURE);
    expect(unitA.unitSubtotalPoisha).toBe(38000);
    expect(unitA.extrasDiscountPoisha).toBe(0);
    expect(unitA.comboDiscountPoisha).toBe(0);
    expect(unitA.unitPricePoisha).toBe(38000);

    const unitB = priceItemUnit(configB, MENU_FIXTURE);
    expect(unitB.unitSubtotalPoisha).toBe(75500);
    expect(unitB.extrasDiscountPoisha).toBe(0);
    expect(unitB.comboDiscountPoisha).toBe(7550);
    expect(unitB.unitPricePoisha).toBe(67950);

    const unitC = priceItemUnit(configC, MENU_FIXTURE);
    expect(unitC.unitSubtotalPoisha).toBe(51500);
    expect(unitC.extrasDiscountPoisha).toBe(2500);
    expect(unitC.comboDiscountPoisha).toBe(0);
    expect(unitC.unitPricePoisha).toBe(49000);
  });

  it('TC-06: applies MORNING15 (C2 = 150.00) before 11:00 Asia/Dhaka on 1,659.50 subtotal -> VAT 75.48, Payable 1,585', () => {
    const cart = [
      { config: configB, quantity: 1 },
      { config: configC, quantity: 2 },
    ];

    const breakdown = priceCart(
      cart,
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T09:15:00+06:00',
      'MORNING15',
    );

    expect(breakdown).toEqual({
      subtotalPoisha: 165950,
      appliedPromo: { id: 'C2', code: 'MORNING15', discountPoisha: 15000 },
      rejectedCoupons: [],
      discountPoisha: 15000,
      discountedSubtotalPoisha: 150950,
      vatPoisha: 7548,
      payableBdt: 1585,
    });

    // Boundary: 04:59:59Z === 10:59:59 Asia/Dhaka (strictly before 11:00 -> valid)
    const boundaryBefore11 = priceCart(
      cart,
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T04:59:59Z',
      'morning15',
    );
    expect(boundaryBefore11.appliedPromo?.id).toBe('C2');
    expect(boundaryBefore11.rejectedCoupons).toEqual([]);
  });

  it('TC-07: rejects MORNING15 at/after 11:00 Asia/Dhaka and falls back to C1 = 100.00 -> VAT 77.98, Payable 1,637', () => {
    const cart = [
      { config: configB, quantity: 1 },
      { config: configC, quantity: 2 },
    ];

    // 05:00:00Z === 11:00:00 Asia/Dhaka (cutoff reached -> rejected)
    const breakdown = priceCart(
      cart,
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T05:00:00Z',
      'MORNING15',
    );

    expect(breakdown).toEqual({
      subtotalPoisha: 165950,
      appliedPromo: { id: 'C1', discountPoisha: 10000 },
      rejectedCoupons: [
        { code: 'MORNING15', reason: 'Valid only before 11:00 Asia/Dhaka' },
      ],
      discountPoisha: 10000,
      discountedSubtotalPoisha: 155950,
      vatPoisha: 7798,
      payableBdt: 1637,
    });
  });

  it('picks C1 on a C1/C2 discount tie, rejects invalid coupons, and skips expired cart reservations', () => {
    const tiedPromos: PromoConfig = {
      c1: { id: 'C1', minSubtotalPoisha: 100000, discountPoisha: 15000 },
      c2: {
        id: 'C2',
        code: 'MORNING15',
        discountPercent: 15,
        maxDiscountPoisha: 15000,
        cutoffHourDhaka: 11,
      },
    };

    const tiedResult = priceCart(
      [{ config: configC, quantity: 3 }], // 147000
      MENU_FIXTURE,
      tiedPromos,
      '2026-11-20T09:00:00+06:00',
      'MORNING15',
    );
    expect(tiedResult.appliedPromo).toEqual({ id: 'C1', discountPoisha: 15000 });

    const invalidCouponResult = priceCart(
      [
        { config: configA, quantity: 1, status: 'active' },
        { config: configB, quantity: 1, status: 'expired' },
      ],
      MENU_FIXTURE,
      PROMO_CONFIG,
      '2026-11-20T09:00:00+06:00',
      'BADCODE',
    );
    expect(invalidCouponResult.subtotalPoisha).toBe(38000);
    expect(invalidCouponResult.appliedPromo).toBeNull();
    expect(invalidCouponResult.rejectedCoupons).toEqual([
      { code: 'BADCODE', reason: 'Invalid coupon code' },
    ]);
  });
});
