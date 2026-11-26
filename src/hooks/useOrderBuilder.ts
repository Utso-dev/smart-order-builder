import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkoutApi,
  editCartItemApi,
  removeCartItemApi,
  reserveCartItemApi,
} from '../api/orderApi';
import { evaluateStock } from '../engines/stockEngine';
import type {
  CartItemReservation,
  GroupId,
  MenuFixture,
  OptionId,
  StoredOrder,
} from '../types/domain';
import { computePoolAfterSold, nextIdempotencyKey } from '../utils/builderDraft';
import { useBuilderDraft } from './useBuilderDraft';
import { useServerCart } from './useServerCart';

interface UiState {
  couponCode: string;
  paymentMethod: 'card' | 'bkash' | 'cash';
  isSubmittingBuilder: boolean;
  isCheckingOut: boolean;
  conflictMessage: string | null;
  checkoutError: string | null;
  lastOrder: StoredOrder | null;
}

/**
 * Coordinates server cart state, builder draft/validation, and idempotent
 * cart & checkout mutations with 409 Conflict recovery.
 */
export function useOrderBuilder() {
  const hydrateDraftRef = useRef<
    ((menu: MenuFixture, cartItems: CartItemReservation[]) => void) | null
  >(null);

  const {
    server,
    serverNowMs,
    syncServerTime,
    syncFromResponse,
    markItemExpired,
  } = useServerCart((menu, cartItems) => {
    hydrateDraftRef.current?.(menu, cartItems);
  });

  const builder = useBuilderDraft(
    server.menu,
    server.poolStock,
    server.cartItems,
  );

  useEffect(() => {
    hydrateDraftRef.current = builder.hydrateDraft;
  }, [builder.hydrateDraft]);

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

  const {
    draft,
    expiredWhileEditing,
    violations,
    stockResult,
    changeOptionQty: updateDraftOption,
    changeQuantity: updateDraftQuantity,
    resetBuilder: clearDraft,
    startEditItem,
    clearEditingId,
  } = builder;

  const changeOptionQty = useCallback(
    (groupId: GroupId, optionId: OptionId, delta: number) => {
      builderIdempRef.current = null;
      updateDraftOption(groupId, optionId, delta);
    },
    [updateDraftOption],
  );

  const changeQuantity = useCallback(
    (quantity: number) => {
      builderIdempRef.current = null;
      updateDraftQuantity(quantity);
    },
    [updateDraftQuantity],
  );

  const resetBuilder = useCallback(() => {
    builderIdempRef.current = null;
    clearDraft();
  }, [clearDraft]);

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
        const latestEval = evaluateStock(
          computePoolAfterSold(data.remainingStock, data.cartItems, menu),
          data.cartItems,
          draft.config,
          draft.quantity,
          menu.groups,
        );
        setUi((u) => ({
          ...u,
          conflictMessage: latestEval.shortageMessage
            ? `Cart updated in another tab. ${latestEval.shortageMessage}`
            : 'Cart updated in another tab. Latest stock and reservations synced.',
        }));
        return;
      }

      if (ok) {
        builderIdempRef.current = null;
        clearDraft();
        setUi((u) => ({ ...u, lastOrder: null }));
      } else {
        setUi((u) => ({
          ...u,
          conflictMessage: data.error ?? 'Could not reserve item.',
        }));
      }
    } catch {
      setUi((u) => ({
        ...u,
        conflictMessage: 'Unable to reserve item right now. Please try again.',
      }));
    } finally {
      setUi((u) => ({ ...u, isSubmittingBuilder: false }));
    }
  }, [server.menu, server.version, draft, ui.isSubmittingBuilder, syncFromResponse, clearDraft]);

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
        markItemExpired(draft.editingItemId, data.version);
      } else if (ok) {
        clearDraft();
      } else {
        setUi((u) => ({
          ...u,
          conflictMessage: data.error ?? 'Could not update reservation.',
        }));
      }
    } catch {
      setUi((u) => ({
        ...u,
        conflictMessage: 'Unable to update reservation right now. Please try again.',
      }));
    } finally {
      setUi((u) => ({ ...u, isSubmittingBuilder: false }));
    }
  }, [
    server.menu,
    server.version,
    draft,
    ui.isSubmittingBuilder,
    expiredWhileEditing,
    reserveNewItem,
    syncFromResponse,
    markItemExpired,
    clearDraft,
  ]);

  const removeCartItem = useCallback(
    async (itemId: string) => {
      if (!server.menu) return;
      try {
        const { status, ok, data } = await removeCartItemApi(itemId, server.version);
        syncFromResponse(server.menu, data);
        if (status === 409) {
          setUi((u) => ({
            ...u,
            conflictMessage: 'Cart updated in another tab. Latest cart synced.',
          }));
        } else if (ok && draft.editingItemId === itemId) {
          clearEditingId();
        }
      } catch {
        setUi((u) => ({
          ...u,
          conflictMessage: 'Unable to remove cart item right now. Please try again.',
        }));
      }
    },
    [server.menu, server.version, draft.editingItemId, syncFromResponse, clearEditingId],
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
        clearEditingId();
      } else {
        setUi((u) => ({
          ...u,
          checkoutError: data.error ?? 'Checkout failed.',
        }));
      }
    } catch {
      setUi((u) => ({
        ...u,
        checkoutError: 'Unable to complete checkout right now. Please try again.',
      }));
    } finally {
      setUi((u) => ({ ...u, isCheckingOut: false }));
    }
  }, [
    server.menu,
    server.version,
    ui.isCheckingOut,
    ui.paymentMethod,
    ui.couponCode,
    syncFromResponse,
    clearEditingId,
  ]);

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
    changeQuantity,
    resetBuilder,
    reserveNewItem,
    submitBuilder,
    editCartItem: (item: CartItemReservation) => {
      builderIdempRef.current = null;
      startEditItem(item);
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
