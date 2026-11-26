import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkoutApi,
  editCartItemApi,
  fetchMenuSnapshot,
  fetchOrdersList,
  removeCartItemApi,
  reserveCartItemApi,
} from '../api/orderApi';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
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
  loadDraft,
  nextIdempotencyKey,
  normalizeConfig,
  saveDraft,
} from '../utils/builderDraft';

export function useOrderBuilder() {
  const [menu, setMenu] = useState<MenuFixture | null>(null);
  const [serverPoolStock, setServerPoolStock] = useState<
    Record<IngredientId, number>
  >({});
  const [cartItems, setCartItems] = useState<CartItemReservation[]>([]);
  const [version, setVersion] = useState<number>(1);
  const [serverClockOffset, setServerClockOffset] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loadError, setLoadError] = useState<string | null>(null);

  const [config, setConfig] = useState<ItemConfig>({});
  const [quantity, setQuantity] = useState<number>(1);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'bkash' | 'cash'>(
    'card',
  );

  const [isSubmittingBuilder, setIsSubmittingBuilder] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<StoredOrder | null>(null);
  const [orders, setOrders] = useState<StoredOrder[]>([]);

  const builderIdempotencyRef = useRef<string | null>(null);
  const checkoutIdempotencyRef = useRef<string | null>(null);
  const serverClockOffsetRef = useRef<number>(0);

  const syncServerTime = useCallback((serverTimeIso: string) => {
    const serverMs = Date.parse(serverTimeIso);
    if (!Number.isNaN(serverMs)) {
      const offset = serverMs - Date.now();
      serverClockOffsetRef.current = offset;
      setServerClockOffset(offset);
      setNowMs(Date.now());
    }
  }, []);

  const applyServerSnapshot = useCallback(
    (
      nextMenu: MenuFixture,
      nextRemainingStock: Record<IngredientId, number>,
      nextCartItems: CartItemReservation[],
      nextVersion: number,
      serverTimeIso: string,
    ) => {
      setServerPoolStock(
        computePoolAfterSold(nextRemainingStock, nextCartItems, nextMenu),
      );
      setCartItems(nextCartItems);
      setVersion(nextVersion);
      syncServerTime(serverTimeIso);
    },
    [syncServerTime],
  );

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
        setMenu(data.menu);
        setOrders(ordersRes.ok ? (ordersRes.data.orders ?? []) : []);
        applyServerSnapshot(
          data.menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );

        const saved = loadDraft();
        if (saved) {
          setConfig(normalizeConfig(saved.config, data.menu));
          setQuantity(saved.quantity);
          const stillActive =
            saved.editingItemId &&
            data.cartItems.some((item) => item.id === saved.editingItemId);
          setEditingItemId(stillActive ? saved.editingItemId : null);
        } else {
          setConfig(createEmptyConfig(data.menu));
        }
      } catch {
        if (!cancelled) setLoadError('Failed to load breakfast menu.');
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [applyServerSnapshot]);

  useEffect(() => {
    if (menu) saveDraft({ config, quantity, editingItemId });
  }, [menu, config, quantity, editingItemId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const tickNow = Date.now();
      setNowMs(tickNow);
      const currentServerNow = tickNow + serverClockOffsetRef.current;
      setCartItems((prev) => {
        const hasNewlyExpired = prev.some(
          (item) =>
            item.status === 'active' &&
            Date.parse(item.expiresAt) <= currentServerNow,
        );
        if (!hasNewlyExpired) return prev;
        return prev.map((item) =>
          item.status === 'active' &&
          Date.parse(item.expiresAt) <= currentServerNow
            ? { ...item, status: 'expired' }
            : item,
        );
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const serverNowMs = nowMs + serverClockOffset;

  const editingItem = useMemo(
    () =>
      editingItemId
        ? cartItems.find((item) => item.id === editingItemId) ?? null
        : null,
    [cartItems, editingItemId],
  );

  const expiredWhileEditing =
    editingItemId !== null &&
    (editingItem === null || editingItem.status === 'expired');

  const violations = useMemo(
    () => (menu ? validate(config, menu.groups, menu.rules) : []),
    [menu, config],
  );

  const stockResult = useMemo(() => {
    if (!menu) {
      return {
        isAvailable: true,
        maxAddablePerOption: {},
        shortages: [],
        shortageMessage: null,
      };
    }
    return evaluateStock(
      serverPoolStock,
      cartItems,
      config,
      quantity,
      menu.groups,
      editingItemId && !expiredWhileEditing ? editingItemId : undefined,
    );
  }, [
    menu,
    serverPoolStock,
    cartItems,
    config,
    quantity,
    editingItemId,
    expiredWhileEditing,
  ]);

  const changeOptionQty = useCallback(
    (groupId: GroupId, optionId: OptionId, delta: number) => {
      builderIdempotencyRef.current = null;
      setConfig((prev) => {
        const currentGroup = prev[groupId] ?? {};
        const nextQty = Math.max(0, (currentGroup[optionId] ?? 0) + delta);
        const updatedGroup = { ...currentGroup };
        if (nextQty === 0) delete updatedGroup[optionId];
        else updatedGroup[optionId] = nextQty;
        return { ...prev, [groupId]: updatedGroup };
      });
    },
    [],
  );

  const changeQuantity = useCallback((nextQty: number) => {
    builderIdempotencyRef.current = null;
    setQuantity(nextQty);
  }, []);

  const resetBuilder = useCallback(() => {
    if (!menu) return;
    builderIdempotencyRef.current = null;
    setEditingItemId(null);
    setConfig(createEmptyConfig(menu));
    setQuantity(1);
  }, [menu]);

  const reserveNewItem = useCallback(async () => {
    if (!menu || isSubmittingBuilder) return;
    setIsSubmittingBuilder(true);
    setConflictMessage(null);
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
      if (data.serverTime) syncServerTime(data.serverTime);

      if (
        status === 409 &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        builderIdempotencyRef.current = null;
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        const latestEval = evaluateStock(
          computePoolAfterSold(data.remainingStock, data.cartItems, menu),
          data.cartItems,
          config,
          quantity,
          menu.groups,
        );
        setConflictMessage(
          latestEval.shortageMessage
            ? `Cart updated in another tab. ${latestEval.shortageMessage}`
            : 'Cart updated in another tab. Latest stock and reservations synced.',
        );
        return;
      }

      if (
        ok &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        builderIdempotencyRef.current = null;
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setEditingItemId(null);
        setConfig(createEmptyConfig(menu));
        setQuantity(1);
        setLastOrder(null);
      } else {
        setConflictMessage(data.error ?? 'Could not reserve item.');
      }
    } finally {
      setIsSubmittingBuilder(false);
    }
  }, [
    menu,
    isSubmittingBuilder,
    config,
    quantity,
    version,
    syncServerTime,
    applyServerSnapshot,
  ]);

  const submitBuilder = useCallback(async () => {
    if (!menu || isSubmittingBuilder) return;
    if (!editingItemId || expiredWhileEditing) {
      await reserveNewItem();
      return;
    }

    setIsSubmittingBuilder(true);
    setConflictMessage(null);
    try {
      const { status, ok, data } = await editCartItemApi({
        itemId: editingItemId,
        config,
        quantity,
        expectedVersion: version,
      });
      if (data.serverTime) syncServerTime(data.serverTime);

      if (
        status === 409 &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setConflictMessage(
          'Cart updated in another tab while editing. Latest state synced.',
        );
        return;
      }

      if (status === 410 && data.serverTime) {
        setCartItems((prev) =>
          prev.map((item) =>
            item.id === editingItemId ? { ...item, status: 'expired' } : item,
          ),
        );
        if (typeof data.version === 'number') setVersion(data.version);
        return;
      }

      if (
        ok &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setEditingItemId(null);
        setConfig(createEmptyConfig(menu));
        setQuantity(1);
      } else {
        setConflictMessage(data.error ?? 'Could not update reservation.');
      }
    } finally {
      setIsSubmittingBuilder(false);
    }
  }, [
    menu,
    isSubmittingBuilder,
    editingItemId,
    expiredWhileEditing,
    reserveNewItem,
    config,
    quantity,
    version,
    syncServerTime,
    applyServerSnapshot,
  ]);

  const editCartItem = useCallback(
    (item: CartItemReservation) => {
      if (!menu) return;
      builderIdempotencyRef.current = null;
      setEditingItemId(item.id);
      setConfig(normalizeConfig(item.config, menu));
      setQuantity(item.quantity);
      setConflictMessage(null);
    },
    [menu],
  );

  const removeCartItem = useCallback(
    async (itemId: string) => {
      if (!menu) return;
      const { status, ok, data } = await removeCartItemApi(itemId, version);
      if (data.serverTime) syncServerTime(data.serverTime);

      if (
        status === 409 &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setConflictMessage('Cart updated in another tab. Latest cart synced.');
        return;
      }

      if (
        ok &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        if (editingItemId === itemId) setEditingItemId(null);
      }
    },
    [menu, version, editingItemId, syncServerTime, applyServerSnapshot],
  );

  const checkout = useCallback(async () => {
    if (!menu || isCheckingOut) return;
    setIsCheckingOut(true);
    setCheckoutError(null);
    setConflictMessage(null);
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
      if (data.serverTime) syncServerTime(data.serverTime);

      if (
        status === 409 &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        checkoutIdempotencyRef.current = null;
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setConflictMessage(
          'Cart changed in another tab before checkout. Please review and pay again.',
        );
        return;
      }

      if (
        ok &&
        data.order &&
        data.cartItems &&
        data.remainingStock &&
        typeof data.version === 'number' &&
        data.serverTime
      ) {
        checkoutIdempotencyRef.current = null;
        applyServerSnapshot(
          menu,
          data.remainingStock,
          data.cartItems,
          data.version,
          data.serverTime,
        );
        setLastOrder(data.order);
        setOrders((prev) =>
          prev.some((existing) => existing.id === data.order!.id)
            ? prev
            : [...prev, data.order!],
        );
        setEditingItemId(null);
      } else {
        checkoutIdempotencyRef.current = null;
        setCheckoutError(data.error ?? 'Checkout failed.');
      }
    } finally {
      setIsCheckingOut(false);
    }
  }, [
    menu,
    isCheckingOut,
    paymentMethod,
    couponCode,
    version,
    syncServerTime,
    applyServerSnapshot,
  ]);

  return {
    menu,
    cartItems,
    version,
    serverNowMs,
    loadError,
    config,
    quantity,
    editingItemId,
    expiredWhileEditing,
    violations,
    stockResult,
    couponCode,
    setCouponCode,
    paymentMethod,
    setPaymentMethod,
    isSubmittingBuilder,
    isCheckingOut,
    conflictMessage,
    dismissConflict: () => setConflictMessage(null),
    checkoutError,
    lastOrder,
    orders,
    syncServerTime,
    changeOptionQty,
    changeQuantity,
    resetBuilder,
    reserveNewItem,
    submitBuilder,
    editCartItem,
    removeCartItem,
    checkout,
  };
}
