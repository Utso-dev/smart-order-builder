import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import {
  checkoutApi,
  editCartItemApi,
  fetchMenuSnapshot,
  fetchOrdersList,
  removeCartItemApi,
  reserveCartItemApi,
  type CartMutationResponse,
} from '../api/orderApi';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
import {
  INITIAL_ORDER_BUILDER_STATE,
  orderBuilderReducer,
  type ServerSnapshotPayload,
} from '../state/orderBuilderReducer';
import type {
  CartItemReservation,
  GroupId,
  MenuFixture,
  OptionId,
  StockValidationResult,
} from '../types/domain';
import {
  computePoolAfterSold,
  loadDraft,
  nextIdempotencyKey,
  saveDraft,
} from '../utils/builderDraft';
import {
  OrderBuilderContext,
  type OrderBuilderContextValue,
} from './orderBuilderStore';

function extractSnapshot(
  menu: MenuFixture,
  data: CartMutationResponse,
): ServerSnapshotPayload | null {
  if (
    !data.cartItems ||
    !data.remainingStock ||
    typeof data.version !== 'number' ||
    !data.serverTime
  ) {
    return null;
  }
  return {
    menu,
    cartItems: data.cartItems,
    remainingStock: data.remainingStock,
    version: data.version,
    serverTime: data.serverTime,
  };
}

export function OrderBuilderProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(
    orderBuilderReducer,
    INITIAL_ORDER_BUILDER_STATE,
  );

  const builderIdempotencyRef = useRef<string | null>(null);
  const checkoutIdempotencyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [menuRes, ordersRes] = await Promise.all([
          fetchMenuSnapshot(),
          fetchOrdersList(),
        ]);
        if (cancelled) return;
        const { data } = menuRes;
        dispatch({
          type: 'INIT_SUCCESS',
          snapshot: {
            menu: data.menu,
            cartItems: data.cartItems,
            remainingStock: data.remainingStock,
            version: data.version,
            serverTime: data.serverTime,
          },
          orders: ordersRes.ok ? (ordersRes.data.orders ?? []) : [],
          draft: loadDraft(),
        });
      } catch {
        if (!cancelled) {
          dispatch({ type: 'INIT_ERROR', message: 'Failed to load breakfast menu.' });
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state.menu) {
      saveDraft({
        config: state.config,
        quantity: state.quantity,
        editingItemId: state.editingItemId,
      });
    }
  }, [state.menu, state.config, state.quantity, state.editingItemId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      dispatch({ type: 'TICK_CLOCK', clientNowMs: Date.now() });
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const serverNowMs = state.nowMs + state.serverClockOffset;

  const editingItem = useMemo(
    () =>
      state.editingItemId
        ? state.cartItems.find((item) => item.id === state.editingItemId) ?? null
        : null,
    [state.cartItems, state.editingItemId],
  );

  const expiredWhileEditing =
    state.editingItemId !== null &&
    (editingItem === null || editingItem.status === 'expired');

  const violations = useMemo(
    () =>
      state.menu
        ? validate(state.config, state.menu.groups, state.menu.rules)
        : [],
    [state.menu, state.config],
  );

  const stockResult = useMemo<StockValidationResult>(() => {
    if (!state.menu) {
      return {
        isAvailable: true,
        maxAddablePerOption: {},
        shortages: [],
        shortageMessage: null,
      };
    }
    return evaluateStock(
      state.serverPoolStock,
      state.cartItems,
      state.config,
      state.quantity,
      state.menu.groups,
      state.editingItemId && !expiredWhileEditing
        ? state.editingItemId
        : undefined,
    );
  }, [
    state.menu,
    state.serverPoolStock,
    state.cartItems,
    state.config,
    state.quantity,
    state.editingItemId,
    expiredWhileEditing,
  ]);

  const syncServerTime = useCallback((serverTime: string) => {
    dispatch({ type: 'SYNC_SERVER_TIME', serverTime, clientNowMs: Date.now() });
  }, []);

  const changeOptionQty = useCallback(
    (groupId: GroupId, optionId: OptionId, delta: number) => {
      builderIdempotencyRef.current = null;
      dispatch({ type: 'CHANGE_OPTION_QTY', groupId, optionId, delta });
    },
    [],
  );

  const changeQuantity = useCallback((quantity: number) => {
    builderIdempotencyRef.current = null;
    dispatch({ type: 'SET_QUANTITY', quantity });
  }, []);

  const resetBuilder = useCallback(() => {
    builderIdempotencyRef.current = null;
    dispatch({ type: 'RESET_BUILDER' });
  }, []);

  const reserveNewItem = useCallback(async () => {
    const { menu, isSubmittingBuilder, config, quantity, version } = state;
    if (!menu || isSubmittingBuilder) return;

    dispatch({ type: 'SET_SUBMITTING_BUILDER', value: true });
    if (!builderIdempotencyRef.current) {
      builderIdempotencyRef.current = nextIdempotencyKey();
    }

    try {
      const { status, ok, data } = await reserveCartItemApi({
        config,
        quantity,
        idempotencyKey: builderIdempotencyRef.current,
        expectedVersion: version,
      });

      const snapshot = extractSnapshot(menu, data);
      if (status === 409 && snapshot) {
        builderIdempotencyRef.current = null;
        const latestEval = evaluateStock(
          computePoolAfterSold(snapshot.remainingStock, snapshot.cartItems, menu),
          snapshot.cartItems,
          config,
          quantity,
          menu.groups,
        );
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          conflictMessage: latestEval.shortageMessage
            ? `Cart updated in another tab. ${latestEval.shortageMessage}`
            : 'Cart updated in another tab. Latest stock and reservations synced.',
        });
        return;
      }

      if (ok && snapshot) {
        builderIdempotencyRef.current = null;
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          resetBuilder: true,
          clearLastOrder: true,
        });
      } else {
        if (data.serverTime) syncServerTime(data.serverTime);
        dispatch({
          type: 'SET_CONFLICT',
          message: data.error ?? 'Could not reserve item.',
        });
      }
    } finally {
      dispatch({ type: 'SET_SUBMITTING_BUILDER', value: false });
    }
  }, [state, syncServerTime]);

  const submitBuilder = useCallback(async () => {
    const { menu, isSubmittingBuilder, editingItemId, config, quantity, version } =
      state;
    if (!menu || isSubmittingBuilder) return;
    if (!editingItemId || expiredWhileEditing) {
      await reserveNewItem();
      return;
    }

    dispatch({ type: 'SET_SUBMITTING_BUILDER', value: true });
    try {
      const { status, ok, data } = await editCartItemApi({
        itemId: editingItemId,
        config,
        quantity,
        expectedVersion: version,
      });

      const snapshot = extractSnapshot(menu, data);
      if (status === 409 && snapshot) {
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          conflictMessage:
            'Cart updated in another tab while editing. Latest state synced.',
        });
        return;
      }

      if (status === 410 && data.serverTime) {
        syncServerTime(data.serverTime);
        dispatch({
          type: 'MARK_ITEM_EXPIRED',
          itemId: editingItemId,
          version: data.version,
        });
        return;
      }

      if (ok && snapshot) {
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          resetBuilder: true,
        });
      } else {
        if (data.serverTime) syncServerTime(data.serverTime);
        dispatch({
          type: 'SET_CONFLICT',
          message: data.error ?? 'Could not update reservation.',
        });
      }
    } finally {
      dispatch({ type: 'SET_SUBMITTING_BUILDER', value: false });
    }
  }, [state, expiredWhileEditing, reserveNewItem, syncServerTime]);

  const editCartItem = useCallback((item: CartItemReservation) => {
    builderIdempotencyRef.current = null;
    dispatch({ type: 'START_EDIT_ITEM', item });
  }, []);

  const removeCartItem = useCallback(
    async (itemId: string) => {
      if (!state.menu) return;
      const { status, ok, data } = await removeCartItemApi(itemId, state.version);
      const snapshot = extractSnapshot(state.menu, data);

      if (status === 409 && snapshot) {
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          conflictMessage: 'Cart updated in another tab. Latest cart synced.',
        });
        return;
      }

      if (ok && snapshot) {
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          removedItemId: itemId,
        });
      } else if (data.serverTime) {
        syncServerTime(data.serverTime);
      }
    },
    [state.menu, state.version, syncServerTime],
  );

  const checkout = useCallback(async () => {
    const { menu, isCheckingOut, paymentMethod, couponCode, version } = state;
    if (!menu || isCheckingOut) return;

    dispatch({ type: 'SET_CHECKING_OUT', value: true });
    if (!checkoutIdempotencyRef.current) {
      checkoutIdempotencyRef.current = nextIdempotencyKey();
    }

    try {
      const { status, ok, data } = await checkoutApi({
        paymentMethod,
        couponCode: couponCode.trim() || null,
        idempotencyKey: checkoutIdempotencyRef.current,
        expectedVersion: version,
      });

      const snapshot = extractSnapshot(menu, data);
      if (status === 409 && snapshot) {
        checkoutIdempotencyRef.current = null;
        dispatch({
          type: 'APPLY_SNAPSHOT',
          snapshot,
          clientNowMs: Date.now(),
          conflictMessage:
            'Cart changed in another tab before checkout. Please review and pay again.',
        });
        return;
      }

      if (ok && data.order && snapshot) {
        checkoutIdempotencyRef.current = null;
        dispatch({
          type: 'CHECKOUT_SUCCESS',
          order: data.order,
          snapshot,
          clientNowMs: Date.now(),
        });
      } else {
        checkoutIdempotencyRef.current = null;
        if (data.serverTime) syncServerTime(data.serverTime);
        dispatch({
          type: 'SET_CHECKOUT_ERROR',
          message: data.error ?? 'Checkout failed.',
        });
      }
    } finally {
      dispatch({ type: 'SET_CHECKING_OUT', value: false });
    }
  }, [state, syncServerTime]);

  const value = useMemo<OrderBuilderContextValue>(
    () => ({
      state,
      serverNowMs,
      expiredWhileEditing,
      violations,
      stockResult,
      actions: {
        syncServerTime,
        changeOptionQty,
        changeQuantity,
        resetBuilder,
        reserveNewItem,
        submitBuilder,
        editCartItem,
        removeCartItem,
        checkout,
        setCouponCode: (couponCode) =>
          dispatch({ type: 'SET_COUPON', couponCode }),
        setPaymentMethod: (paymentMethod) =>
          dispatch({ type: 'SET_PAYMENT_METHOD', paymentMethod }),
        dismissConflict: () => dispatch({ type: 'SET_CONFLICT', message: null }),
      },
    }),
    [
      state,
      serverNowMs,
      expiredWhileEditing,
      violations,
      stockResult,
      syncServerTime,
      changeOptionQty,
      changeQuantity,
      resetBuilder,
      reserveNewItem,
      submitBuilder,
      editCartItem,
      removeCartItem,
      checkout,
    ],
  );

  return (
    <OrderBuilderContext.Provider value={value}>
      {children}
    </OrderBuilderContext.Provider>
  );
}
