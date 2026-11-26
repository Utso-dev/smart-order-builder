import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

interface ServerState {
  menu: MenuFixture | null;
  poolStock: Record<IngredientId, number>;
  cartItems: CartItemReservation[];
  orders: StoredOrder[];
  version: number;
  clockOffset: number;
  nowMs: number;
  loadError: string | null;
}

interface DraftState {
  config: ItemConfig;
  quantity: number;
  editingItemId: string | null;
}

interface UiState {
  couponCode: string;
  paymentMethod: 'card' | 'bkash' | 'cash';
  isSubmittingBuilder: boolean;
  isCheckingOut: boolean;
  conflictMessage: string | null;
  checkoutError: string | null;
  lastOrder: StoredOrder | null;
}

export function useOrderBuilder() {
  const [server, setServer] = useState<ServerState>(() => ({
    menu: null,
    poolStock: {},
    cartItems: [],
    orders: [],
    version: 1,
    clockOffset: 0,
    nowMs: Date.now(),
    loadError: null,
  }));
  const [draft, setDraft] = useState<DraftState>({
    config: {},
    quantity: 1,
    editingItemId: null,
  });
  const [ui, setUi] = useState<UiState>({
    couponCode: '',
    paymentMethod: 'card',
    isSubmittingBuilder: false,
    isCheckingOut: false,
    conflictMessage: null,
    checkoutError: null,
    lastOrder: null,
  });

  const builderIdempRef = useRef<string | null>(null);
  const checkoutIdempRef = useRef<string | null>(null);

  const syncServerTime = useCallback((serverTimeIso: string) => {
    const serverMs = Date.parse(serverTimeIso);
    if (Number.isNaN(serverMs)) return;
    const now = Date.now();
    setServer((s) => ({ ...s, clockOffset: serverMs - now, nowMs: now }));
  }, []);

  const syncFromResponse = useCallback(
    (menu: MenuFixture, data: CartMutationResponse, newOrder?: StoredOrder) => {
      const now = Date.now();
      const serverMs = data.serverTime ? Date.parse(data.serverTime) : NaN;
      setServer((s) => {
        const hasSnapshot =
          data.cartItems &&
          data.remainingStock &&
          typeof data.version === 'number';
        const orders =
          newOrder && !s.orders.some((o) => o.id === newOrder.id)
            ? [...s.orders, newOrder]
            : s.orders;
        return {
          ...s,
          nowMs: now,
          clockOffset: Number.isNaN(serverMs) ? s.clockOffset : serverMs - now,
          poolStock: hasSnapshot
            ? computePoolAfterSold(data.remainingStock!, data.cartItems!, menu)
            : s.poolStock,
          cartItems: hasSnapshot ? data.cartItems! : s.cartItems,
          version: hasSnapshot ? data.version! : s.version,
          orders,
        };
      });
    },
    [],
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
        const { menu, remainingStock, cartItems, version, serverTime } =
          menuRes.data;
        const now = Date.now();
        const serverMs = Date.parse(serverTime);
        setServer({
          menu,
          poolStock: computePoolAfterSold(remainingStock, cartItems, menu),
          cartItems,
          orders: ordersRes.ok ? (ordersRes.data.orders ?? []) : [],
          version,
          clockOffset: Number.isNaN(serverMs) ? 0 : serverMs - now,
          nowMs: now,
          loadError: null,
        });

        const saved = loadDraft();
        setDraft(
          saved
            ? {
                config: normalizeConfig(saved.config, menu),
                quantity: saved.quantity,
                editingItemId:
                  saved.editingItemId &&
                  cartItems.some((i) => i.id === saved.editingItemId)
                    ? saved.editingItemId
                    : null,
              }
            : { config: createEmptyConfig(menu), quantity: 1, editingItemId: null },
        );
      } catch {
        if (!cancelled) {
          setServer((s) => ({ ...s, loadError: 'Failed to load breakfast menu.' }));
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (server.menu) saveDraft(draft);
  }, [server.menu, draft]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setServer((s) => {
        const srvNow = now + s.clockOffset;
        const expired = s.cartItems.some(
          (i) => i.status === 'active' && Date.parse(i.expiresAt) <= srvNow,
        );
        return {
          ...s,
          nowMs: now,
          cartItems: expired
            ? s.cartItems.map((i) =>
                i.status === 'active' && Date.parse(i.expiresAt) <= srvNow
                  ? { ...i, status: 'expired' }
                  : i,
              )
            : s.cartItems,
        };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const serverNowMs = server.nowMs + server.clockOffset;
  const editingItem = useMemo(
    () => server.cartItems.find((i) => i.id === draft.editingItemId) ?? null,
    [server.cartItems, draft.editingItemId],
  );
  const expiredWhileEditing =
    draft.editingItemId !== null &&
    (editingItem === null || editingItem.status === 'expired');

  const violations = useMemo(
    () =>
      server.menu
        ? validate(draft.config, server.menu.groups, server.menu.rules)
        : [],
    [server.menu, draft.config],
  );

  const stockResult = useMemo(
    () =>
      server.menu
        ? evaluateStock(
            server.poolStock,
            server.cartItems,
            draft.config,
            draft.quantity,
            server.menu.groups,
            draft.editingItemId && !expiredWhileEditing
              ? draft.editingItemId
              : undefined,
          )
        : {
            isAvailable: true,
            maxAddablePerOption: {},
            shortages: [],
            shortageMessage: null,
          },
    [server.menu, server.poolStock, server.cartItems, draft, expiredWhileEditing],
  );

  const changeOptionQty = useCallback(
    (groupId: GroupId, optionId: OptionId, delta: number) => {
      builderIdempRef.current = null;
      setDraft((d) => {
        const group = { ...(d.config[groupId] ?? {}) };
        const nextQty = Math.max(0, (group[optionId] ?? 0) + delta);
        if (nextQty === 0) delete group[optionId];
        else group[optionId] = nextQty;
        return { ...d, config: { ...d.config, [groupId]: group } };
      });
    },
    [],
  );

  const resetBuilder = useCallback(() => {
    if (!server.menu) return;
    builderIdempRef.current = null;
    setDraft({
      config: createEmptyConfig(server.menu),
      quantity: 1,
      editingItemId: null,
    });
  }, [server.menu]);

  const reserveNewItem = useCallback(async () => {
    const menu = server.menu;
    if (!menu || ui.isSubmittingBuilder) return;
    setUi((u) => ({ ...u, isSubmittingBuilder: true, conflictMessage: null }));
    builderIdempRef.current ??= nextIdempotencyKey();

    try {
      const { status, ok, data } = await reserveCartItemApi({
        config: draft.config,
        quantity: draft.quantity,
        idempotencyKey: builderIdempRef.current,
        expectedVersion: server.version,
      });
      syncFromResponse(menu, data);

      if (status === 409 && data.cartItems && data.remainingStock) {
        builderIdempRef.current = null;
        const evalRes = evaluateStock(
          computePoolAfterSold(data.remainingStock, data.cartItems, menu),
          data.cartItems,
          draft.config,
          draft.quantity,
          menu.groups,
        );
        setUi((u) => ({
          ...u,
          conflictMessage: evalRes.shortageMessage
            ? `Cart updated in another tab. ${evalRes.shortageMessage}`
            : 'Cart updated in another tab. Latest stock and reservations synced.',
        }));
        return;
      }

      if (ok) {
        builderIdempRef.current = null;
        resetBuilder();
        setUi((u) => ({ ...u, lastOrder: null }));
      } else {
        setUi((u) => ({
          ...u,
          conflictMessage: data.error ?? 'Could not reserve item.',
        }));
      }
    } finally {
      setUi((u) => ({ ...u, isSubmittingBuilder: false }));
    }
  }, [server.menu, server.version, draft, ui.isSubmittingBuilder, syncFromResponse, resetBuilder]);

  const submitBuilder = useCallback(async () => {
    const menu = server.menu;
    if (!menu || ui.isSubmittingBuilder) return;
    if (!draft.editingItemId || expiredWhileEditing) {
      await reserveNewItem();
      return;
    }

    setUi((u) => ({ ...u, isSubmittingBuilder: true, conflictMessage: null }));
    try {
      const { status, ok, data } = await editCartItemApi({
        itemId: draft.editingItemId,
        config: draft.config,
        quantity: draft.quantity,
        expectedVersion: server.version,
      });
      syncFromResponse(menu, data);

      if (status === 409) {
        setUi((u) => ({
          ...u,
          conflictMessage:
            'Cart updated in another tab while editing. Latest state synced.',
        }));
      } else if (status === 410) {
        setServer((s) => ({
          ...s,
          version: data.version ?? s.version,
          cartItems: s.cartItems.map((i) =>
            i.id === draft.editingItemId ? { ...i, status: 'expired' } : i,
          ),
        }));
      } else if (ok) {
        resetBuilder();
      } else {
        setUi((u) => ({
          ...u,
          conflictMessage: data.error ?? 'Could not update reservation.',
        }));
      }
    } finally {
      setUi((u) => ({ ...u, isSubmittingBuilder: false }));
    }
  }, [server.menu, server.version, draft, ui.isSubmittingBuilder, expiredWhileEditing, reserveNewItem, syncFromResponse, resetBuilder]);

  const removeCartItem = useCallback(
    async (itemId: string) => {
      if (!server.menu) return;
      const { status, ok, data } = await removeCartItemApi(itemId, server.version);
      syncFromResponse(server.menu, data);
      if (status === 409) {
        setUi((u) => ({
          ...u,
          conflictMessage: 'Cart updated in another tab. Latest cart synced.',
        }));
      } else if (ok && draft.editingItemId === itemId) {
        setDraft((d) => ({ ...d, editingItemId: null }));
      }
    },
    [server.menu, server.version, draft.editingItemId, syncFromResponse],
  );

  const checkout = useCallback(async () => {
    if (!server.menu || ui.isCheckingOut) return;
    setUi((u) => ({
      ...u,
      isCheckingOut: true,
      checkoutError: null,
      conflictMessage: null,
    }));
    checkoutIdempRef.current ??= nextIdempotencyKey();

    try {
      const { status, ok, data } = await checkoutApi({
        paymentMethod: ui.paymentMethod,
        couponCode: ui.couponCode.trim() || null,
        idempotencyKey: checkoutIdempRef.current,
        expectedVersion: server.version,
      });
      syncFromResponse(server.menu, data, ok ? data.order : undefined);
      checkoutIdempRef.current = null;

      if (status === 409) {
        setUi((u) => ({
          ...u,
          conflictMessage:
            'Cart changed in another tab before checkout. Please review and pay again.',
        }));
      } else if (ok && data.order) {
        setUi((u) => ({ ...u, lastOrder: data.order! }));
        setDraft((d) => ({ ...d, editingItemId: null }));
      } else {
        setUi((u) => ({
          ...u,
          checkoutError: data.error ?? 'Checkout failed.',
        }));
      }
    } finally {
      setUi((u) => ({ ...u, isCheckingOut: false }));
    }
  }, [server.menu, server.version, ui.isCheckingOut, ui.paymentMethod, ui.couponCode, syncFromResponse]);

  return {
    server,
    draft,
    ui,
    serverNowMs,
    expiredWhileEditing,
    violations,
    stockResult,
    syncServerTime,
    changeOptionQty,
    changeQuantity: (quantity: number) => {
      builderIdempRef.current = null;
      setDraft((d) => ({ ...d, quantity }));
    },
    resetBuilder,
    reserveNewItem,
    submitBuilder,
    editCartItem: (item: CartItemReservation) => {
      if (!server.menu) return;
      builderIdempRef.current = null;
      setDraft({
        config: normalizeConfig(item.config, server.menu),
        quantity: item.quantity,
        editingItemId: item.id,
      });
      setUi((u) => ({ ...u, conflictMessage: null }));
    },
    removeCartItem,
    checkout,
    setCouponCode: (couponCode: string) =>
      setUi((u) => ({ ...u, couponCode })),
    setPaymentMethod: (paymentMethod: 'card' | 'bkash' | 'cash') =>
      setUi((u) => ({ ...u, paymentMethod })),
    dismissConflict: () => setUi((u) => ({ ...u, conflictMessage: null })),
  };
}
