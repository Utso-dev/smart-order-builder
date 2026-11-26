export type IngredientId = string;
export type OptionId = string;
export type GroupId = string;

export interface OptionItem {
  id: OptionId;
  name: string;
  pricePoisha: number;
  ingredients: Record<IngredientId, number>;
  image?: string;
}

export interface OptionGroup {
  id: GroupId;
  name: string;
  min: number;
  max: number;
  step?: number;
  maxDistinct?: number;
  maxPerOption?: number;
  options: OptionItem[];
}

export type CrossGroupRule =
  | {
      id: string;
      type: 'requires';
      optionId: OptionId;
      requiredAnyOf: OptionId[];
    }
  | {
      id: string;
      type: 'excludes';
      optionId: OptionId;
      excludedOptionIds: OptionId[];
    }
  | {
      id: string;
      type: 'overrideLimit';
      triggerOptionId: OptionId;
      targetGroupId: GroupId;
      newMax: number;
    };

export interface MenuFixture {
  productId: string;
  productName: string;
  basePricePoisha: number;
  groups: OptionGroup[];
  rules: CrossGroupRule[];
  initialStock: Record<IngredientId, number>;
}

export interface PromoConfig {
  c1: {
    id: 'C1';
    minSubtotalPoisha: number;
    discountPoisha: number;
  };
  c2: {
    id: 'C2';
    code: string;
    discountPercent: number;
    maxDiscountPoisha: number;
    cutoffHourDhaka: number;
  };
}

export type ItemConfig = Record<GroupId, Record<OptionId, number>>;

export interface Violation {
  id: string;
  message: string;
}

export interface CartItemReservation {
  id: string;
  config: ItemConfig;
  quantity: number;
  reservedAt: string;
  expiresAt: string;
  status: 'active' | 'expired';
}

export interface StockValidationResult {
  isAvailable: boolean;
  maxAddablePerOption: Record<OptionId, number>;
  shortages: Array<{ ingredientId: IngredientId; missing: number }>;
  shortageMessage: string | null;
}

export interface PricingBreakdown {
  subtotalPoisha: number;
  appliedPromo: { id: string; code?: string; discountPoisha: number } | null;
  rejectedCoupons: Array<{ code: string; reason: string }>;
  discountPoisha: number;
  discountedSubtotalPoisha: number;
  vatPoisha: number;
  payableBdt: number;
}

export interface StoredOrderLine {
  qty: number;
  options: Record<OptionId, number>;
  unitPricePoisha: number;
  lineTotalPoisha: number;
}

export interface StoredOrder {
  id: string;
  createdAt: string;
  paymentMethod: 'card' | 'bkash' | 'cash';
  couponCode: string | null;
  lines: StoredOrderLine[];
  pricing: PricingBreakdown;
}
