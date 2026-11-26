import { useCallback, useEffect, useMemo, useState } from 'react';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
import type {
  CartItemReservation,
  GroupId,
  IngredientId,
  ItemConfig,
  MenuFixture,
  OptionId,
} from '../types/domain';
import {
  createEmptyConfig,
  loadDraft,
  normalizeConfig,
  saveDraft,
} from '../utils/builderDraft';

export interface DraftState {
  config: ItemConfig;
  quantity: number;
  editingItemId: string | null;
}

/**
 * Manages the active breakfast builder draft, localStorage persistence,
 * live rule violations, and net-difference stock validation.
 */
export function useBuilderDraft(
  menu: MenuFixture | null,
  poolStock: Record<IngredientId, number>,
  cartItems: CartItemReservation[],
) {
  const [draft, setDraft] = useState<DraftState>({
    config: {},
    quantity: 1,
    editingItemId: null,
  });

  useEffect(() => {
    if (menu) saveDraft(draft);
  }, [menu, draft]);

  const hydrateDraft = useCallback(
    (loadedMenu: MenuFixture, loadedCart: CartItemReservation[]) => {
      const saved = loadDraft();
      setDraft(
        saved
          ? {
              config: normalizeConfig(saved.config, loadedMenu),
              quantity: saved.quantity,
              editingItemId:
                saved.editingItemId &&
                loadedCart.some((i) => i.id === saved.editingItemId)
                  ? saved.editingItemId
                  : null,
            }
          : {
              config: createEmptyConfig(loadedMenu),
              quantity: 1,
              editingItemId: null,
            },
      );
    },
    [],
  );

  const editingItem = useMemo(
    () => cartItems.find((i) => i.id === draft.editingItemId) ?? null,
    [cartItems, draft.editingItemId],
  );

  const expiredWhileEditing =
    draft.editingItemId !== null &&
    (editingItem === null || editingItem.status === 'expired');

  const violations = useMemo(
    () => (menu ? validate(draft.config, menu.groups, menu.rules) : []),
    [menu, draft.config],
  );

  const stockResult = useMemo(
    () =>
      menu
        ? evaluateStock(
            poolStock,
            cartItems,
            draft.config,
            draft.quantity,
            menu.groups,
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
    [menu, poolStock, cartItems, draft, expiredWhileEditing],
  );

  const changeOptionQty = useCallback(
    (groupId: GroupId, optionId: OptionId, delta: number) => {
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

  const changeQuantity = useCallback((quantity: number) => {
    setDraft((d) => ({ ...d, quantity }));
  }, []);

  const resetBuilder = useCallback(() => {
    if (!menu) return;
    setDraft({
      config: createEmptyConfig(menu),
      quantity: 1,
      editingItemId: null,
    });
  }, [menu]);

  const startEditItem = useCallback(
    (item: CartItemReservation) => {
      if (!menu) return;
      setDraft({
        config: normalizeConfig(item.config, menu),
        quantity: item.quantity,
        editingItemId: item.id,
      });
    },
    [menu],
  );

  const clearEditingId = useCallback(() => {
    setDraft((d) => ({ ...d, editingItemId: null }));
  }, []);

  return {
    draft,
    hydrateDraft,
    expiredWhileEditing,
    violations,
    stockResult,
    changeOptionQty,
    changeQuantity,
    resetBuilder,
    startEditItem,
    clearEditingId,
  };
}
