import type {
  CartItemReservation,
  IngredientId,
  ItemConfig,
  OptionGroup,
  OptionId,
  OptionItem,
  StockValidationResult,
} from '../types/domain';

function buildOptionRegistry(groups: OptionGroup[]): {
  optionById: Record<OptionId, OptionItem>;
  orderedIngredients: IngredientId[];
} {
  const optionById: Record<OptionId, OptionItem> = {};
  const orderedIngredients: IngredientId[] = [];
  const seenIngredients = new Set<IngredientId>();

  for (const group of groups) {
    for (const option of group.options) {
      optionById[option.id] = option;
      for (const ingredientId of Object.keys(option.ingredients)) {
        if (!seenIngredients.has(ingredientId)) {
          seenIngredients.add(ingredientId);
          orderedIngredients.push(ingredientId);
        }
      }
    }
  }

  return { optionById, orderedIngredients };
}

function accumulateConfigUsage(
  config: ItemConfig,
  multiplier: number,
  optionById: Record<OptionId, OptionItem>,
  target: Record<IngredientId, number>,
): void {
  if (multiplier <= 0) return;

  for (const groupSelections of Object.values(config)) {
    if (!groupSelections) continue;
    for (const [optionId, qty] of Object.entries(groupSelections)) {
      if (qty <= 0) continue;
      const option = optionById[optionId];
      if (!option) continue;

      for (const [ingredientId, perUnit] of Object.entries(option.ingredients)) {
        if (perUnit <= 0) continue;
        target[ingredientId] = (target[ingredientId] ?? 0) + perUnit * qty * multiplier;
      }
    }
  }
}

/**
 * Sums ingredient usage across all active cart reservations.
 */
export function sumActiveCartUsage(
  activeCartItems: CartItemReservation[],
  groups: OptionGroup[],
): Record<IngredientId, number> {
  const { optionById } = buildOptionRegistry(groups);
  const used: Record<IngredientId, number> = {};
  for (const item of activeCartItems) {
    if (item.status === 'active') {
      accumulateConfigUsage(item.config, item.quantity, optionById, used);
    }
  }
  return used;
}

/**
 * Evaluates shared ingredient availability across active cart reservations and
 * the current configuration scaled by itemQuantity.
 */
export function evaluateStock(
  totalStock: Record<IngredientId, number>,
  activeCartItems: CartItemReservation[],
  currentConfig: ItemConfig,
  itemQuantity: number,
  groups: OptionGroup[],
  editingItemId?: string,
): StockValidationResult {
  const { optionById, orderedIngredients } = buildOptionRegistry(groups);
  const effectiveItemQty = Math.max(0, itemQuantity);

  const usedByOthers: Record<IngredientId, number> = {};
  for (const item of activeCartItems) {
    if (item.status !== 'active') continue;
    if (editingItemId !== undefined && item.id === editingItemId) continue;
    accumulateConfigUsage(item.config, item.quantity, optionById, usedByOthers);
  }

  const usedByCurrent: Record<IngredientId, number> = {};
  accumulateConfigUsage(currentConfig, effectiveItemQty, optionById, usedByCurrent);

  const allIngredientIds = [...orderedIngredients];
  const seen = new Set(allIngredientIds);
  for (const id of [
    ...Object.keys(totalStock),
    ...Object.keys(usedByOthers),
    ...Object.keys(usedByCurrent),
  ]) {
    if (!seen.has(id)) {
      seen.add(id);
      allIngredientIds.push(id);
    }
  }

  const remainingByIngredient: Record<IngredientId, number> = {};
  const shortages: Array<{ ingredientId: IngredientId; missing: number }> = [];

  for (const ingredientId of allIngredientIds) {
    const stock = totalStock[ingredientId] ?? 0;
    const totalNeeded = (usedByOthers[ingredientId] ?? 0) + (usedByCurrent[ingredientId] ?? 0);
    const remaining = stock - totalNeeded;
    remainingByIngredient[ingredientId] = remaining;

    if (remaining < 0) {
      shortages.push({ ingredientId, missing: -remaining });
    }
  }

  const maxAddablePerOption: Record<OptionId, number> = {};
  for (const group of groups) {
    for (const option of group.options) {
      const requiredEntries = Object.entries(option.ingredients).filter(
        ([, perUnit]) => perUnit > 0,
      );

      if (requiredEntries.length === 0 || effectiveItemQty === 0) {
        maxAddablePerOption[option.id] = Infinity;
        continue;
      }

      let maxAddable = Infinity;
      for (const [ingredientId, perUnit] of requiredEntries) {
        const remaining = Math.max(0, remainingByIngredient[ingredientId] ?? 0);
        const costPerAddition = perUnit * effectiveItemQty;
        const possibleForIngredient = Math.floor(remaining / costPerAddition);
        if (possibleForIngredient < maxAddable) {
          maxAddable = possibleForIngredient;
        }
      }

      maxAddablePerOption[option.id] = maxAddable;
    }
  }

  const shortageMessage =
    shortages.length > 0
      ? `Short: ${shortages.map((s) => `${s.missing} ${s.ingredientId}`).join(', ')}`
      : null;

  return {
    isAvailable: shortages.length === 0,
    maxAddablePerOption,
    shortages,
    shortageMessage,
  };
}
