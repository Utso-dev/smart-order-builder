import { createContext, useContext } from 'react';
import type { OrderBuilderState } from '../state/orderBuilderReducer';
import type {
  CartItemReservation,
  GroupId,
  OptionId,
  StockValidationResult,
  Violation,
} from '../types/domain';

export interface OrderBuilderContextValue {
  state: OrderBuilderState;
  serverNowMs: number;
  expiredWhileEditing: boolean;
  violations: Violation[];
  stockResult: StockValidationResult;
  actions: {
    syncServerTime: (serverTimeIso: string) => void;
    changeOptionQty: (groupId: GroupId, optionId: OptionId, delta: number) => void;
    changeQuantity: (quantity: number) => void;
    resetBuilder: () => void;
    reserveNewItem: () => Promise<void>;
    submitBuilder: () => Promise<void>;
    editCartItem: (item: CartItemReservation) => void;
    removeCartItem: (itemId: string) => Promise<void>;
    checkout: () => Promise<void>;
    setCouponCode: (couponCode: string) => void;
    setPaymentMethod: (method: 'card' | 'bkash' | 'cash') => void;
    dismissConflict: () => void;
  };
}

export const OrderBuilderContext =
  createContext<OrderBuilderContextValue | null>(null);

export function useOrderBuilderContext(): OrderBuilderContextValue {
  const ctx = useContext(OrderBuilderContext);
  if (!ctx) {
    throw new Error(
      'useOrderBuilderContext must be used inside OrderBuilderProvider.',
    );
  }
  return ctx;
}
