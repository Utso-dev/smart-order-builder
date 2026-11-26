import { MENU_FIXTURE } from '../../mocks/menuFixture';
import type {
  CartItemReservation,
  CrossGroupRule,
  ItemConfig,
  OptionGroup,
} from '../../types/domain';
import { validate } from '../rulesEngine';
import { evaluateStock } from '../stockEngine';

const { groups, rules, initialStock } = MENU_FIXTURE;

function makeReservation(
  id: string,
  config: ItemConfig,
  quantity: number,
  status: 'active' | 'expired' = 'active',
): CartItemReservation {
  return {
    id,
    config,
    quantity,
    reservedAt: '2026-11-26T09:00:00+06:00',
    expiresAt: '2026-11-26T09:15:00+06:00',
    status,
  };
}

describe('rulesEngine (TC-01 to TC-04)', () => {
  it('TC-01: validates group limits (min, max, step, maxDistinct, maxPerOption) and passes valid config', () => {
    const validConfig: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { ketchup: 1 },
    };
    expect(validate(validConfig, groups, rules)).toEqual([]);

    const invalidConfig: ItemConfig = {
      bread: {}, // min 1 violated
      eggs: { fried: 3 }, // step 2 violated
      protein: { sausage: 2, bacon: 2 }, // max 3 violated (4 > 3)
      extras: {},
      sauce: { ketchup: 2, chili: 1, hollandaise: 0 }, // max 2 (3 > 2), maxPerOption 1 (ketchup 2 > 1)
    };
    const violations = validate(invalidConfig, groups, rules);
    const ids = violations.map((v) => v.id);

    expect(ids).toContain('group-bread-min');
    expect(ids).toContain('group-eggs-step');
    expect(ids).toContain('group-protein-max');
    expect(ids).toContain('group-sauce-max');
    expect(ids).toContain('group-sauce-maxPerOption-ketchup');

    // maxDistinct 2 violated when 3 distinct sauces are selected
    const tooManyDistinctSauces: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { ketchup: 1, hollandaise: 1, chili: 1 },
    };
    const distinctViolations = validate(tooManyDistinctSauces, groups, rules);
    expect(distinctViolations.map((v) => v.id)).toContain('group-sauce-maxDistinct');
  });

  it('TC-02: enforces cross-group requires (R1) and excludes (R2, R4)', () => {
    // R1: hollandaise requires scrambled or omelette
    const hollandaiseWithFriedOnly: ItemConfig = {
      bread: { toast: 1 },
      eggs: { fried: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { hollandaise: 1 },
    };
    const r1Violations = validate(hollandaiseWithFriedOnly, groups, rules);
    expect(r1Violations.map((v) => v.id)).toEqual(['R1']);

    // Satisfied when omelette is present
    const hollandaiseWithOmelette: ItemConfig = {
      bread: { toast: 1 },
      eggs: { omelette: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { hollandaise: 1 },
    };
    expect(validate(hollandaiseWithOmelette, groups, rules)).toEqual([]);

    // R2: tofu excludes sausage and bacon
    const tofuWithMeat: ItemConfig = {
      bread: { paratha: 1 },
      eggs: { scrambled: 2 },
      protein: { tofu: 1, sausage: 1, bacon: 1 },
      extras: {},
      sauce: {},
    };
    const r2Violations = validate(tofuWithMeat, groups, rules);
    expect(r2Violations.map((v) => v.id)).toEqual(['R2']);
    expect(r2Violations[0].message).toContain('Chicken Sausage');
    expect(r2Violations[0].message).toContain('Beef Bacon');

    // R4: chili excludes hollandaise
    const chiliWithHollandaise: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: { chili: 1, hollandaise: 1 },
    };
    const r4Violations = validate(chiliWithHollandaise, groups, rules);
    expect(r4Violations.map((v) => v.id)).toEqual(['R4']);
  });

  it('TC-03: enforces overrideLimit (R3) so croissant caps extras at 2 instead of base max 4', () => {
    const toastWithFourExtras: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: { hashbrown: 1, mushroom: 1, beans: 1, cheese: 1 },
      sauce: {},
    };
    expect(validate(toastWithFourExtras, groups, rules)).toEqual([]);

    const croissantWithTwoExtras: ItemConfig = {
      bread: { croissant: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: { hashbrown: 1, mushroom: 1 },
      sauce: {},
    };
    expect(validate(croissantWithTwoExtras, groups, rules)).toEqual([]);

    const croissantWithThreeExtras: ItemConfig = {
      bread: { croissant: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: { hashbrown: 1, mushroom: 1, beans: 1 },
      sauce: {},
    };
    const r3Violations = validate(croissantWithThreeExtras, groups, rules);
    expect(r3Violations).toHaveLength(1);
    expect(r3Violations[0].id).toBe('R3');
  });

  it('TC-04: returns EVERY simultaneous violation and operates purely data-driven with custom schemas', () => {
    // Multiple violations at once across group limits and R1, R2, R3, R4
    const allBroken: ItemConfig = {
      bread: { croissant: 1 },
      eggs: { fried: 1 }, // min 2 & step 2 violated
      protein: { tofu: 1, sausage: 1 }, // R2 violated
      extras: { hashbrown: 1, mushroom: 1, beans: 1 }, // R3 violated (3 > 2)
      sauce: { hollandaise: 1, chili: 1 }, // R1 (no scrambled/omelette) & R4 (chili+hollandaise) violated
    };
    const allViolations = validate(allBroken, groups, rules);
    const ids = allViolations.map((v) => v.id);

    expect(ids).toContain('group-eggs-min');
    expect(ids).toContain('group-eggs-step');
    expect(ids).toContain('R1');
    expect(ids).toContain('R2');
    expect(ids).toContain('R3');
    expect(ids).toContain('R4');
    expect(allViolations.length).toBeGreaterThanOrEqual(6);

    // Custom synthetic groups & rules (proves zero hardcoded IDs or limits, and override > base max)
    const customGroups: OptionGroup[] = [
      {
        id: 'base',
        name: 'Base',
        min: 1,
        max: 1,
        options: [{ id: 'rice', name: 'Rice', pricePoisha: 100, ingredients: {} }],
      },
      {
        id: 'toppings',
        name: 'Toppings',
        min: 0,
        max: 1,
        options: [
          { id: 'nuts', name: 'Nuts', pricePoisha: 50, ingredients: {} },
          { id: 'honey', name: 'Honey', pricePoisha: 50, ingredients: {} },
          { id: 'seeds', name: 'Seeds', pricePoisha: 50, ingredients: {} },
        ],
      },
    ];
    const customRules: CrossGroupRule[] = [
      {
        id: 'CR-UP',
        type: 'overrideLimit',
        triggerOptionId: 'rice',
        targetGroupId: 'toppings',
        newMax: 3, // override raises max above base max 1
      },
    ];
    const customConfig: ItemConfig = {
      base: { rice: 1 },
      toppings: { nuts: 1, honey: 1, seeds: 1 },
    };
    expect(validate(customConfig, customGroups, customRules)).toEqual([]);
  });
});

describe('stockEngine (TC-08 to TC-11)', () => {
  it('TC-08: calculates maxAddablePerOption accurately and returns Infinity for zero-ingredient options', () => {
    const config: ItemConfig = {
      bread: { toast: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: {},
      sauce: {},
    };

    const result = evaluateStock(initialStock, [], config, 1, groups);

    expect(result.isAvailable).toBe(true);
    expect(result.shortages).toEqual([]);
    expect(result.shortageMessage).toBeNull();
    // egg: 10 - 2 = 8 remaining
    expect(result.maxAddablePerOption.fried).toBe(8);
    expect(result.maxAddablePerOption.scrambled).toBe(8);
    expect(result.maxAddablePerOption.omelette).toBe(4);
    // sausage: 4 - 1 = 3 remaining
    expect(result.maxAddablePerOption.sausage).toBe(3);
    // zero-ingredient sauces are unbounded
    expect(result.maxAddablePerOption.ketchup).toBe(Infinity);
    expect(result.maxAddablePerOption.chili).toBe(Infinity);
  });

  it('TC-09: tracks shared consumption across active cart items, ignores expired ones, and formats shortages', () => {
    const activeCart: CartItemReservation[] = [
      makeReservation(
        'cart-1',
        {
          bread: { paratha: 1 },
          eggs: { omelette: 2 }, // 4 eggs
          protein: { sausage: 1 },
          extras: { cheese: 2 }, // 2 cheese
          sauce: {},
        },
        1,
        'active',
      ),
      makeReservation(
        'cart-expired',
        {
          bread: { croissant: 2 },
          eggs: { omelette: 4 },
          protein: { bacon: 3 },
          extras: { cheese: 4 },
          sauce: {},
        },
        2,
        'expired',
      ),
    ];

    const currentConfig: ItemConfig = {
      bread: { paratha: 1 },
      eggs: { omelette: 2 }, // 4 eggs * qty 2 = 8 eggs (+ 4 in cart = 12 vs stock 10 -> Short 2 egg)
      protein: { sausage: 1 },
      extras: { cheese: 2 }, // 2 cheese * qty 2 = 4 cheese (+ 2 in cart = 6 vs stock 4 -> Short 2 cheese)
      sauce: {},
    };

    const result = evaluateStock(initialStock, activeCart, currentConfig, 2, groups);

    expect(result.isAvailable).toBe(false);
    expect(result.shortages).toEqual([
      { ingredientId: 'egg', missing: 2 },
      { ingredientId: 'cheese', missing: 2 },
    ]);
    expect(result.shortageMessage).toBe('Short: 2 egg, 2 cheese');
    expect(result.maxAddablePerOption.fried).toBe(0);
    expect(result.maxAddablePerOption.cheese).toBe(0);
  });

  it('TC-10: supports net-difference editing via editingItemId without double-counting the edited item', () => {
    const activeCart: CartItemReservation[] = [
      makeReservation(
        'item-1',
        {
          bread: { croissant: 1 }, // 1 croissant
          eggs: { scrambled: 2 }, // 2 eggs
          protein: { sausage: 1 },
          extras: { cheese: 2 }, // 2 cheese
          sauce: {},
        },
        1,
      ),
      makeReservation(
        'item-2',
        {
          bread: { croissant: 1 }, // 1 croissant (total croissants in stock = 2)
          eggs: { fried: 2 },
          protein: { tofu: 1 },
          extras: { cheese: 1 }, // 1 cheese
          sauce: {},
        },
        1,
      ),
    ];

    const editedConfig: ItemConfig = {
      bread: { croissant: 1 },
      eggs: { scrambled: 2 },
      protein: { sausage: 1 },
      extras: { cheese: 3 }, // increasing cheese from 2 -> 3 (total 1 + 3 = 4 <= 4)
      sauce: {},
    };

    // Without editingItemId, croissant (1+1+1=3 > 2) and cheese (2+1+3=6 > 4) are both short
    const asNewItem = evaluateStock(initialStock, activeCart, editedConfig, 1, groups);
    expect(asNewItem.isAvailable).toBe(false);
    expect(asNewItem.shortageMessage).toBe('Short: 1 croissant, 2 cheese');

    // With editingItemId, item-1's own croissant and cheese are available to itself
    const whileEditing = evaluateStock(
      initialStock,
      activeCart,
      editedConfig,
      1,
      groups,
      'item-1',
    );
    expect(whileEditing.isAvailable).toBe(true);
    expect(whileEditing.shortages).toEqual([]);
    expect(whileEditing.shortageMessage).toBeNull();
    expect(whileEditing.maxAddablePerOption.croissant).toBe(0);
    expect(whileEditing.maxAddablePerOption.cheese).toBe(0);

    // Exceeding net stock while editing reports only the net shortage
    const overEditedConfig: ItemConfig = {
      ...editedConfig,
      extras: { cheese: 4 },
    };
    const overResult = evaluateStock(
      initialStock,
      activeCart,
      overEditedConfig,
      1,
      groups,
      'item-1',
    );
    expect(overResult.isAvailable).toBe(false);
    expect(overResult.shortageMessage).toBe('Short: 1 cheese');
  });

  it('TC-11: scales ingredient requirements by itemQuantity (1-3) and works with arbitrary stock schemas', () => {
    const config: ItemConfig = {
      bread: { croissant: 1 }, // stock 2; qty 3 needs 3 -> short 1 croissant
      eggs: { scrambled: 2 }, // stock 10; qty 3 needs 6 -> 4 remaining
      protein: { bacon: 1 }, // stock 3; qty 3 needs 3 -> 0 remaining
      extras: {},
      sauce: {},
    };

    const result = evaluateStock(initialStock, [], config, 3, groups);
    expect(result.isAvailable).toBe(false);
    expect(result.shortageMessage).toBe('Short: 1 croissant');
    // 4 eggs remaining / (1 egg * qty 3) = 1 fried addable, 0 omelette addable
    expect(result.maxAddablePerOption.fried).toBe(1);
    expect(result.maxAddablePerOption.omelette).toBe(0);
    expect(result.maxAddablePerOption.bacon).toBe(0);
    expect(result.maxAddablePerOption.ketchup).toBe(Infinity);

    // Arbitrary custom stock & groups
    const customGroups: OptionGroup[] = [
      {
        id: 'drink',
        name: 'Drink',
        min: 1,
        max: 2,
        options: [
          {
            id: 'latte',
            name: 'Latte',
            pricePoisha: 20000,
            ingredients: { espresso: 2, milk: 1 },
          },
          { id: 'water', name: 'Water', pricePoisha: 0, ingredients: {} },
        ],
      },
    ];
    const customStock = { espresso: 5, milk: 4 };
    const customResult = evaluateStock(
      customStock,
      [],
      { drink: { latte: 1 } },
      2,
      customGroups,
    );
    expect(customResult.isAvailable).toBe(true);
    // remaining espresso: 5 - 4 = 1 -> floor(1 / (2*2)) = 0 latte addable
    expect(customResult.maxAddablePerOption.latte).toBe(0);
    expect(customResult.maxAddablePerOption.water).toBe(Infinity);
  });
});
