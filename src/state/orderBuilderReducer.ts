import type {
  CartItemReservation,
  GroupId,
  IngredientId,
  ItemConfig,
  MenuFixture,
  OptionId,
  StoredOrder,
} from '../types/domain';
import {
  computePoolAfterSold,
  createEmptyConfig,
  normalizeConfig,
} from '../utils/builderDraft';

export interface OrderBuilderState {
  menu: MenuFixture | null;
  serverPoolStock: Record<IngredientId, number>;
  cartItems: CartItemReservation[];
  version: number;
  serverClockOffset: number;
  nowMs: number;
  loadError: string | null;

  config: ItemConfig;
  quantity: number;
  editingItemId: string | null;
  couponCode: string;
  paymentMethod: 'card' | 'bkash' | 'cash';

  isSubmittingBuilder: boolean;
  isCheckingOut: boolean;
  conflictMessage: string | null;
  checkoutError: string | null;
  lastOrder: StoredOrder | null;
  orders: StoredOrder[];
}

export const INITIAL_ORDER_BUILDER_STATE: OrderBuilderState = {
  menu: null,
  serverPoolStock: {},
  cartItems: [],
  version: 1,
  serverClockOffset: 0,
  nowMs: Date.now(),
  loadError: null,

  config: {},
  quantity: 1,
  editingItemId: null,
  couponCode: '',
  paymentMethod: 'card',

  isSubmittingBuilder: false,
  isCheckingOut: false,
  conflictMessage: null,
  checkoutError: null,
  lastOrder: null,
  orders: [],
};

export interface ServerSnapshotPayload {
  menu: MenuFixture;
  remainingStock: Record<IngredientId, number>;
  cartItems: CartItemReservation[];
  version: number;
  serverTime: string;
}

export type OrderBuilderAction =
  | {
      type: 'INIT_SUCCESS';
      snapshot: ServerSnapshotPayload;
      orders: StoredOrder[];
      draft: {
        config: ItemConfig;
        quantity: number;
        editingItemId: string | null;
      } | null;
    }
  | { type: 'INIT_ERROR'; message: string }
  | { type: 'SYNC_SERVER_TIME'; serverTime: string; clientNowMs: number }
  | { type: 'TICK_CLOCK'; clientNowMs: number }
  | {
      type: 'APPLY_SNAPSHOT';
      snapshot: ServerSnapshotPayload;
      clientNowMs: number;
      resetBuilder?: boolean;
      clearLastOrder?: boolean;
      conflictMessage?: string | null;
      removedItemId?: string;
    }
  | { type: 'CHANGE_OPTION_QTY'; groupId: GroupId; optionId: OptionId; delta: number }
  | { type: 'SET_QUANTITY'; quantity: number }
  | { type: 'RESET_BUILDER' }
  | { type: 'START_EDIT_ITEM'; item: CartItemReservation }
  | { type: 'MARK_ITEM_EXPIRED'; itemId: string; version?: number }
  | { type: 'SET_COUPON'; couponCode: string }
  | { type: 'SET_PAYMENT_METHOD'; paymentMethod: 'card' | 'bkash' | 'cash' }
  | { type: 'SET_SUBMITTING_BUILDER'; value: boolean }
  | { type: 'SET_CHECKING_OUT'; value: boolean }
  | { type: 'SET_CONFLICT'; message: string | null }
  | { type: 'SET_CHECKOUT_ERROR'; message: string | null }
  | {
      type: 'CHECKOUT_SUCCESS';
      order: StoredOrder;
      snapshot: ServerSnapshotPayload;
      clientNowMs: number;
    };

function applyClockOffset(
  serverTime: string,
  clientNowMs: number,
  fallbackOffset: number,
): number {
  const serverMs = Date.parse(serverTime);
  return Number.isNaN(serverMs) ? fallbackOffset : serverMs - clientNowMs;
}

function expireItemsAt(
  cartItems: CartItemReservation[],
  serverNowMs: number,
): CartItemReservation[] {
  const hasNewlyExpired = cartItems.some(
    (item) =>
      item.status === 'active' && Date.parse(item.expiresAt) <= serverNowMs,
  );
  if (!hasNewlyExpired) return cartItems;

  return cartItems.map((item) =>
    item.status === 'active' && Date.parse(item.expiresAt) <= serverNowMs
      ? { ...item, status: 'expired' }
      : item,
  );
}

export function orderBuilderReducer(
  state: OrderBuilderState,
  action: OrderBuilderAction,
): OrderBuilderState {
  switch (action.type) {
    case 'INIT_SUCCESS': {
      const { snapshot, orders, draft } = action;
      const nowMs = Date.now();
      const stillActiveEdit =
        draft?.editingItemId &&
        snapshot.cartItems.some((item) => item.id === draft.editingItemId);

      return {
        ...state,
        menu: snapshot.menu,
        orders,
        serverPoolStock: computePoolAfterSold(
          snapshot.remainingStock,
          snapshot.cartItems,
          snapshot.menu,
        ),
        cartItems: snapshot.cartItems,
        version: snapshot.version,
        serverClockOffset: applyClockOffset(
          snapshot.serverTime,
          nowMs,
          state.serverClockOffset,
        ),
        nowMs,
        config: draft
          ? normalizeConfig(draft.config, snapshot.menu)
          : createEmptyConfig(snapshot.menu),
        quantity: draft?.quantity ?? 1,
        editingItemId: stillActiveEdit ? draft!.editingItemId : null,
      };
    }

    case 'INIT_ERROR':
      return { ...state, loadError: action.message };

    case 'SYNC_SERVER_TIME':
      return {
        ...state,
        serverClockOffset: applyClockOffset(
          action.serverTime,
          action.clientNowMs,
          state.serverClockOffset,
        ),
        nowMs: action.clientNowMs,
      };

    case 'TICK_CLOCK': {
      const serverNowMs = action.clientNowMs + state.serverClockOffset;
      return {
        ...state,
        nowMs: action.clientNowMs,
        cartItems: expireItemsAt(state.cartItems, serverNowMs),
      };
    }

    case 'APPLY_SNAPSHOT': {
      const { snapshot, clientNowMs } = action;
      const shouldClearEdit =
        action.resetBuilder ||
        (action.removedItemId !== undefined &&
          state.editingItemId === action.removedItemId);

      return {
        ...state,
        serverPoolStock: computePoolAfterSold(
          snapshot.remainingStock,
          snapshot.cartItems,
          snapshot.menu,
        ),
        cartItems: snapshot.cartItems,
        version: snapshot.version,
        serverClockOffset: applyClockOffset(
          snapshot.serverTime,
          clientNowMs,
          state.serverClockOffset,
        ),
        nowMs: clientNowMs,
        config: action.resetBuilder
          ? createEmptyConfig(snapshot.menu)
          : state.config,
        quantity: action.resetBuilder ? 1 : state.quantity,
        editingItemId: shouldClearEdit ? null : state.editingItemId,
        lastOrder: action.clearLastOrder ? null : state.lastOrder,
        conflictMessage:
          action.conflictMessage !== undefined
            ? action.conflictMessage
            : state.conflictMessage,
      };
    }

    case 'CHANGE_OPTION_QTY': {
      const currentGroup = state.config[action.groupId] ?? {};
      const nextQty = Math.max(0, (currentGroup[action.optionId] ?? 0) + action.delta);
      const updatedGroup = { ...currentGroup };
      if (nextQty === 0) delete updatedGroup[action.optionId];
      else updatedGroup[action.optionId] = nextQty;

      return {
        ...state,
        config: { ...state.config, [action.groupId]: updatedGroup },
      };
    }

    case 'SET_QUANTITY':
      return { ...state, quantity: action.quantity };

    case 'RESET_BUILDER':
      if (!state.menu) return state;
      return {
        ...state,
        editingItemId: null,
        config: createEmptyConfig(state.menu),
        quantity: 1,
      };

    case 'START_EDIT_ITEM':
      if (!state.menu) return state;
      return {
        ...state,
        editingItemId: action.item.id,
        config: normalizeConfig(action.item.config, state.menu),
        quantity: action.item.quantity,
        conflictMessage: null,
      };

    case 'MARK_ITEM_EXPIRED':
      return {
        ...state,
        version: action.version ?? state.version,
        cartItems: state.cartItems.map((item) =>
          item.id === action.itemId ? { ...item, status: 'expired' } : item,
        ),
      };

    case 'SET_COUPON':
      return { ...state, couponCode: action.couponCode };

    case 'SET_PAYMENT_METHOD':
      return { ...state, paymentMethod: action.paymentMethod };

    case 'SET_SUBMITTING_BUILDER':
      return {
        ...state,
        isSubmittingBuilder: action.value,
        conflictMessage: action.value ? null : state.conflictMessage,
      };

    case 'SET_CHECKING_OUT':
      return {
        ...state,
        isCheckingOut: action.value,
        checkoutError: action.value ? null : state.checkoutError,
        conflictMessage: action.value ? null : state.conflictMessage,
      };

    case 'SET_CONFLICT':
      return { ...state, conflictMessage: action.message };

    case 'SET_CHECKOUT_ERROR':
      return { ...state, checkoutError: action.message };

    case 'CHECKOUT_SUCCESS': {
      const { order, snapshot, clientNowMs } = action;
      const exists = state.orders.some((o) => o.id === order.id);

      return {
        ...state,
        serverPoolStock: computePoolAfterSold(
          snapshot.remainingStock,
          snapshot.cartItems,
          snapshot.menu,
        ),
        cartItems: snapshot.cartItems,
        version: snapshot.version,
        serverClockOffset: applyClockOffset(
          snapshot.serverTime,
          clientNowMs,
          state.serverClockOffset,
        ),
        nowMs: clientNowMs,
        lastOrder: order,
        orders: exists ? state.orders : [...state.orders, order],
        editingItemId: null,
      };
    }
  }
}
