import { sumActiveCartUsage } from '../engines/stockEngine';
import type {
  CartItemReservation,
  IngredientId,
  ItemConfig,
  MenuFixture,
} from '../types/domain';

const DRAFT_STORAGE_KEY = 'devs_stream_breakfast_draft_v1';

export interface BuilderDraft {
  config: ItemConfig;
  quantity: number;
  editingItemId: string | null;
}

export function createEmptyConfig(menu: MenuFixture): ItemConfig {
  const empty: ItemConfig = {};
  for (const group of menu.groups) {
    empty[group.id] = {};
  }
  return empty;
}

export function normalizeConfig(config: ItemConfig, menu: MenuFixture): ItemConfig {
  const normalized: ItemConfig = {};
  for (const group of menu.groups) {
    normalized[group.id] = { ...(config[group.id] ?? {}) };
  }
  return normalized;
}

export function loadDraft(): BuilderDraft | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BuilderDraft>;
    if (!parsed || typeof parsed !== 'object' || !parsed.config) return null;
    return {
      config: parsed.config,
      quantity:
        typeof parsed.quantity === 'number' &&
        parsed.quantity >= 1 &&
        parsed.quantity <= 3
          ? parsed.quantity
          : 1,
      editingItemId:
        typeof parsed.editingItemId === 'string' ? parsed.editingItemId : null,
    };
  } catch {
    return null;
  }
}

export function saveDraft(draft: BuilderDraft): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
}

export function computePoolAfterSold(
  remainingStock: Record<IngredientId, number>,
  activeItems: CartItemReservation[],
  menu: MenuFixture,
): Record<IngredientId, number> {
  const reserved = sumActiveCartUsage(activeItems, menu.groups);
  const pool = { ...remainingStock };
  for (const [ingId, qty] of Object.entries(reserved)) {
    pool[ingId] = (pool[ingId] ?? 0) + qty;
  }
  return pool;
}

export function nextIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
