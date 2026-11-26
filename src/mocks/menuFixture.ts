import type { MenuFixture, PromoConfig } from '../types/domain';

export const MENU_FIXTURE: MenuFixture = {
  productId: 'breakfast',
  productName: 'Build Your Breakfast',
  basePricePoisha: 25000,
  groups: [
    {
      id: 'bread',
      name: 'Bread',
      min: 1,
      max: 1,
      options: [
        { id: 'toast', name: 'Toast', pricePoisha: 0, ingredients: { toast: 1 }, image: '/images/food/toast.jpg' },
        { id: 'paratha', name: 'Paratha', pricePoisha: 2000, ingredients: { paratha: 1 }, image: '/images/food/paratha.jpg' },
        { id: 'croissant', name: 'Croissant', pricePoisha: 6000, ingredients: { croissant: 1 }, image: '/images/food/croissant.jpg' },
      ],
    },
    {
      id: 'eggs',
      name: 'Eggs',
      min: 2,
      max: 6,
      step: 2,
      options: [
        { id: 'fried', name: 'Fried', pricePoisha: 3000, ingredients: { egg: 1 }, image: '/images/food/fried.jpg' },
        { id: 'scrambled', name: 'Scrambled', pricePoisha: 3500, ingredients: { egg: 1 }, image: '/images/food/scrambled.jpg' },
        { id: 'omelette', name: 'Omelette', pricePoisha: 7000, ingredients: { egg: 2 }, image: '/images/food/omelette.svg' },
      ],
    },
    {
      id: 'protein',
      name: 'Protein',
      min: 1,
      max: 3,
      options: [
        { id: 'sausage', name: 'Chicken Sausage', pricePoisha: 6000, ingredients: { sausage: 1 }, image: '/images/food/sausage.jpg' },
        { id: 'bacon', name: 'Beef Bacon', pricePoisha: 9000, ingredients: { bacon: 1 }, image: '/images/food/bacon.svg' },
        { id: 'tofu', name: 'Tofu', pricePoisha: 5000, ingredients: { tofu: 1 }, image: '/images/food/tofu.jpg' },
      ],
    },
    {
      id: 'extras',
      name: 'Extras',
      min: 0,
      max: 4,
      options: [
        { id: 'hashbrown', name: 'Hash Brown', pricePoisha: 4000, ingredients: { hashbrown: 1 }, image: '/images/food/hashbrown.jpg' },
        { id: 'mushroom', name: 'Mushroom', pricePoisha: 3000, ingredients: { mushroom: 1 }, image: '/images/food/mushroom.svg' },
        { id: 'beans', name: 'Baked Beans', pricePoisha: 2500, ingredients: { beans: 1 }, image: '/images/food/beans.jpg' },
        { id: 'cheese', name: 'Cheese', pricePoisha: 3500, ingredients: { cheese: 1 }, image: '/images/food/cheese.jpg' },
      ],
    },
    {
      id: 'sauce',
      name: 'Sauce',
      min: 0,
      max: 2,
      maxDistinct: 2,
      maxPerOption: 1,
      options: [
        { id: 'ketchup', name: 'Ketchup', pricePoisha: 0, ingredients: {}, image: '/images/food/ketchup.jpg' },
        { id: 'hollandaise', name: 'Hollandaise', pricePoisha: 2500, ingredients: { hollandaise: 1 }, image: '/images/food/hollandaise.jpg' },
        { id: 'chili', name: 'Chili', pricePoisha: 1000, ingredients: {}, image: '/images/food/chili.jpg' },
      ],
    },
  ],
  rules: [
    {
      id: 'R1',
      type: 'requires',
      optionId: 'hollandaise',
      requiredAnyOf: ['scrambled', 'omelette'],
    },
    {
      id: 'R2',
      type: 'excludes',
      optionId: 'tofu',
      excludedOptionIds: ['sausage', 'bacon'],
    },
    {
      id: 'R3',
      type: 'overrideLimit',
      triggerOptionId: 'croissant',
      targetGroupId: 'extras',
      newMax: 2,
    },
    {
      id: 'R4',
      type: 'excludes',
      optionId: 'chili',
      excludedOptionIds: ['hollandaise'],
    },
  ],
  initialStock: {
    egg: 10,
    sausage: 4,
    bacon: 3,
    tofu: 5,
    croissant: 2,
    paratha: 10,
    toast: 20,
    hashbrown: 6,
    mushroom: 6,
    beans: 8,
    cheese: 4,
    hollandaise: 5,
  },
};

export const PROMO_CONFIG: PromoConfig = {
  c1: {
    id: 'C1',
    minSubtotalPoisha: 120000,
    discountPoisha: 10000,
  },
  c2: {
    id: 'C2',
    code: 'MORNING15',
    discountPercent: 15,
    maxDiscountPoisha: 15000,
    cutoffHourDhaka: 11,
  },
};
