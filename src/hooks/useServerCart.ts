import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchMenuSnapshot,
  fetchOrdersList,
  type CartMutationResponse,
} from '../api/orderApi';
import type {
  CartItemReservation,
  IngredientId,
  MenuFixture,
  StoredOrder,
} from '../types/domain';
import { computePoolAfterSold } from '../utils/builderDraft';

export interface ServerState {
  menu: MenuFixture | null;
  poolStock: Record<IngredientId, number>;
  cartItems: CartItemReservation[];
  orders: StoredOrder[];
  version: number;
  clockOffset: number;
  nowMs: number;
  loadError: string | null;
}

/**
 * Manages server state hydration (/api/menu, /api/orders), server clock offset,
 * 1-second reservation expiration ticks, and atomic snapshot synchronization.
 */
export function useServerCart(
  onMenuLoaded?: (menu: MenuFixture, cartItems: CartItemReservation[]) => void,
) {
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

  const onMenuLoadedRef = useRef(onMenuLoaded);
  useEffect(() => {
    onMenuLoadedRef.current = onMenuLoaded;
  }, [onMenuLoaded]);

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
        onMenuLoadedRef.current?.(menu, cartItems);
      } catch {
        if (!cancelled) {
          setServer((s) => ({
            ...s,
            loadError: 'Failed to load breakfast menu.',
          }));
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setServer((s) => {
        const srvNow = now + s.clockOffset;
        const hasExpired = s.cartItems.some(
          (i) => i.status === 'active' && Date.parse(i.expiresAt) <= srvNow,
        );
        return {
          ...s,
          nowMs: now,
          cartItems: hasExpired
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

  const markItemExpired = useCallback(
    (itemId: string, nextVersion?: number) => {
      setServer((s) => ({
        ...s,
        version: nextVersion ?? s.version,
        cartItems: s.cartItems.map((i) =>
          i.id === itemId ? { ...i, status: 'expired' } : i,
        ),
      }));
    },
    [],
  );

  return {
    server,
    serverNowMs: server.nowMs + server.clockOffset,
    syncServerTime,
    syncFromResponse,
    markItemExpired,
  };
}
