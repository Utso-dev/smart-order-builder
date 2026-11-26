import { priceCart, priceItemUnit } from '../engines/pricingEngine';
import { validate } from '../engines/rulesEngine';
import { evaluateStock } from '../engines/stockEngine';
import type {
  CartItemReservation,
  IngredientId,
  ItemConfig,
  MenuFixture,
  OptionId,
  PricingBreakdown,
  PromoConfig,
  StoredOrder,
  StoredOrderLine,
  Violation,
} from '../types/domain';
import { MENU_FIXTURE, PROMO_CONFIG } from './menuFixture';
import ordersSeed from './orders.seed.json';

export const SERVER_CLOCK_OFFSET_MS = 90_000;
export const RESERVATION_TTL_MS = 300_000;
const STORAGE_KEY = 'devs_stream_breakfast_store_v1';

interface CachedIdempotentResponse {
  status: number;
  body: Record<string, unknown>;
}

interface PersistedServerState {
  version: number;
  soldStock: Record<IngredientId, number>;
  cart: CartItemReservation[];
  orders: StoredOrder[];
  idempotency: Record<string, CachedIdempotentResponse>;
}

interface SeedOrderInput {
  id: string;
  createdAt: string;
  paymentMethod: 'card' | 'bkash' | 'cash';
  couponCode: string | null;
  lines: Array<{ qty: number; options: Record<OptionId, number> }>;
}

export interface PriceSimulationConfig {
  minLatencyMs: number;
  maxLatencyMs: number;
  failureRate: number;
  randomFn?: () => number;
}

const DEFAULT_PRICE_SIM_CONFIG: PriceSimulationConfig = {
  minLatencyMs: 200,
  maxLatencyMs: 1500,
  failureRate: 0.15,
};

let priceSimConfig: PriceSimulationConfig = { ...DEFAULT_PRICE_SIM_CONFIG };
let memoryFallbackStorage: string | null = null;

export function configurePriceEndpoint(
  overrides: Partial<PriceSimulationConfig>,
): void {
  priceSimConfig = { ...priceSimConfig, ...overrides };
}

export function resetPriceEndpointConfig(): void {
  priceSimConfig = { ...DEFAULT_PRICE_SIM_CONFIG };
}

export function getPriceSimulationConfig(): PriceSimulationConfig {
  return priceSimConfig;
}

export function getServerNowMs(): number {
  return Date.now() + SERVER_CLOCK_OFFSET_MS;
}

export function getServerTimeIso(nowMs: number = getServerNowMs()): string {
  return new Date(nowMs).toISOString();
}

function readStorageRaw(): string | null {
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(STORAGE_KEY);
  }
  return memoryFallbackStorage;
}

function writeStorageRaw(value: string): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, value);
  } else {
    memoryFallbackStorage = value;
  }
}

export function resetServerStore(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_KEY);
  }
  memoryFallbackStorage = null;
}

function buildOptionToGroupMap(menu: MenuFixture): Record<OptionId, string> {
  const map: Record<OptionId, string> = {};
  for (const group of menu.groups) {
    for (const option of group.options) {
      map[option.id] = group.id;
    }
  }
  return map;
}

export function optionsToItemConfig(
  options: Record<OptionId, number>,
  menu: MenuFixture = MENU_FIXTURE,
): ItemConfig {
  const optionToGroup = buildOptionToGroupMap(menu);
  const config: ItemConfig = {};

  for (const group of menu.groups) {
    config[group.id] = {};
  }

  for (const [optionId, qty] of Object.entries(options)) {
    if (qty <= 0) continue;
    const groupId = optionToGroup[optionId];
    if (!groupId) continue;
    config[groupId][optionId] = (config[groupId][optionId] ?? 0) + qty;
  }

  return config;
}

export function itemConfigToFlatOptions(
  config: ItemConfig,
): Record<OptionId, number> {
  const options: Record<OptionId, number> = {};
  for (const groupSelections of Object.values(config)) {
    if (!groupSelections) continue;
    for (const [optionId, qty] of Object.entries(groupSelections)) {
      if (qty > 0) {
        options[optionId] = (options[optionId] ?? 0) + qty;
      }
    }
  }
  return options;
}

function seedInitialOrders(): StoredOrder[] {
  const rawOrders = (ordersSeed as { orders: SeedOrderInput[] }).orders;
  return rawOrders.map((seed) => {
    const lineItems = seed.lines.map((line) => {
      const config = optionsToItemConfig(line.options, MENU_FIXTURE);
      const { unitPricePoisha } = priceItemUnit(config, MENU_FIXTURE);
      const storedLine: StoredOrderLine = {
        qty: line.qty,
        options: { ...line.options },
        unitPricePoisha,
        lineTotalPoisha: unitPricePoisha * line.qty,
      };
      return { config, qty: line.qty, storedLine };
    });

    const pricing = priceCart(
      lineItems.map((l) => ({ config: l.config, quantity: l.qty })),
      MENU_FIXTURE,
      PROMO_CONFIG,
      seed.createdAt,
      seed.couponCode,
    );

    return {
      id: seed.id,
      createdAt: seed.createdAt,
      paymentMethod: seed.paymentMethod,
      couponCode: seed.couponCode,
      lines: lineItems.map((l) => l.storedLine),
      pricing,
    };
  });
}

function loadOrInitializeState(): PersistedServerState {
  const raw = readStorageRaw();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedServerState>;
      const orders =
        Array.isArray(parsed.orders) && parsed.orders.length > 0
          ? parsed.orders
          : seedInitialOrders();
      return {
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        soldStock: parsed.soldStock ?? {},
        cart: Array.isArray(parsed.cart) ? parsed.cart : [],
        orders,
        idempotency: parsed.idempotency ?? {},
      };
    } catch {
      // Fall through to fresh initialization if corrupted
    }
  }

  const initialState: PersistedServerState = {
    version: 1,
    soldStock: {},
    cart: [],
    orders: seedInitialOrders(),
    idempotency: {},
  };
  writeStorageRaw(JSON.stringify(initialState));
  return initialState;
}

function syncExpirations(
  state: PersistedServerState,
  serverNowMs: number,
): boolean {
  let changed = false;
  for (const item of state.cart) {
    if (item.status === 'active' && Date.parse(item.expiresAt) <= serverNowMs) {
      item.status = 'expired';
      changed = true;
    }
  }
  return changed;
}

function getAvailableAfterSold(
  soldStock: Record<IngredientId, number>,
): Record<IngredientId, number> {
  const available: Record<IngredientId, number> = {};
  for (const [ingredientId, initialQty] of Object.entries(
    MENU_FIXTURE.initialStock,
  )) {
    available[ingredientId] = Math.max(
      0,
      initialQty - (soldStock[ingredientId] ?? 0),
    );
  }
  return available;
}

function computeRemainingStock(
  state: PersistedServerState,
): Record<IngredientId, number> {
  const availableAfterSold = getAvailableAfterSold(state.soldStock);
  const optionIngredients: Record<OptionId, Record<IngredientId, number>> = {};

  for (const group of MENU_FIXTURE.groups) {
    for (const option of group.options) {
      optionIngredients[option.id] = option.ingredients;
    }
  }

  const remaining = { ...availableAfterSold };
  for (const item of state.cart) {
    if (item.status !== 'active') continue;
    for (const groupSelections of Object.values(item.config)) {
      if (!groupSelections) continue;
      for (const [optionId, qty] of Object.entries(groupSelections)) {
        if (qty <= 0) continue;
        const ingredients = optionIngredients[optionId];
        if (!ingredients) continue;
        for (const [ingredientId, perUnit] of Object.entries(ingredients)) {
          remaining[ingredientId] = Math.max(
            0,
            (remaining[ingredientId] ?? 0) - perUnit * qty * item.quantity,
          );
        }
      }
    }
  }

  return remaining;
}

function activeItemsOf(state: PersistedServerState): CartItemReservation[] {
  return state.cart.filter((item) => item.status === 'active');
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function generateNextOrderId(orders: StoredOrder[]): string {
  let maxNum = 1000;
  for (const order of orders) {
    const match = /^ORD-(\d+)$/.exec(order.id);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `ORD-${maxNum + 1}`;
}

export interface ServerResult {
  status: number;
  body: Record<string, unknown>;
}

function conflictResponse(
  state: PersistedServerState,
  serverTime: string,
): ServerResult {
  return {
    status: 409,
    body: {
      error: 'Cart version mismatch. State has changed in another session.',
      code: 'VERSION_CONFLICT',
      cartItems: activeItemsOf(state),
      remainingStock: computeRemainingStock(state),
      version: state.version,
      serverTime,
    },
  };
}

export function getMenuSnapshot(): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  if (syncExpirations(state, serverNowMs)) {
    writeStorageRaw(JSON.stringify(state));
  }

  return {
    status: 200,
    body: {
      menu: MENU_FIXTURE as MenuFixture,
      promos: PROMO_CONFIG as PromoConfig,
      remainingStock: computeRemainingStock(state),
      cartItems: activeItemsOf(state),
      version: state.version,
      serverTime,
    },
  };
}

export function previewPrice(input: {
  cartItems?: Array<{ config: ItemConfig; quantity: number; status?: 'active' | 'expired' }>;
  couponCode?: string | null;
}): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  if (syncExpirations(state, serverNowMs)) {
    writeStorageRaw(JSON.stringify(state));
  }

  const itemsToPrice = input.cartItems ?? activeItemsOf(state);
  const pricing: PricingBreakdown = priceCart(
    itemsToPrice,
    MENU_FIXTURE,
    PROMO_CONFIG,
    serverTime,
    input.couponCode,
  );

  return {
    status: 200,
    body: {
      pricing,
      serverTime,
    },
  };
}

export function reserveCartItem(input: {
  config: ItemConfig;
  quantity: number;
  idempotencyKey: string;
  expectedVersion: number;
}): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  const expiredChanged = syncExpirations(state, serverNowMs);

  const cached = state.idempotency[input.idempotencyKey];
  if (cached) {
    if (expiredChanged) {
      writeStorageRaw(JSON.stringify(state));
    }
    return {
      status: cached.status,
      body: { ...cached.body, serverTime },
    };
  }

  if (expiredChanged) {
    writeStorageRaw(JSON.stringify(state));
  }

  if (input.expectedVersion !== state.version) {
    return conflictResponse(state, serverTime);
  }

  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 3) {
    return {
      status: 422,
      body: {
        error: 'Quantity must be an integer between 1 and 3.',
        code: 'INVALID_QUANTITY',
        serverTime,
      },
    };
  }

  const violations: Violation[] = validate(
    input.config,
    MENU_FIXTURE.groups,
    MENU_FIXTURE.rules,
  );
  if (violations.length > 0) {
    return {
      status: 422,
      body: {
        error: 'Configuration violates menu rules.',
        code: 'VALIDATION_ERROR',
        violations,
        serverTime,
      },
    };
  }

  const availableAfterSold = getAvailableAfterSold(state.soldStock);
  const activeItems = activeItemsOf(state);
  const stockCheck = evaluateStock(
    availableAfterSold,
    activeItems,
    input.config,
    input.quantity,
    MENU_FIXTURE.groups,
  );

  if (!stockCheck.isAvailable) {
    return {
      status: 422,
      body: {
        error: stockCheck.shortageMessage ?? 'Insufficient stock.',
        code: 'INSUFFICIENT_STOCK',
        shortages: stockCheck.shortages,
        shortageMessage: stockCheck.shortageMessage,
        remainingStock: computeRemainingStock(state),
        serverTime,
      },
    };
  }

  const newReservation: CartItemReservation = {
    id: generateId('res'),
    config: input.config,
    quantity: input.quantity,
    reservedAt: serverTime,
    expiresAt: getServerTimeIso(serverNowMs + RESERVATION_TTL_MS),
    status: 'active',
  };

  state.cart.push(newReservation);
  state.version += 1;

  const responseBody: Record<string, unknown> = {
    item: newReservation,
    cartItems: activeItemsOf(state),
    remainingStock: computeRemainingStock(state),
    version: state.version,
    serverTime,
  };

  state.idempotency[input.idempotencyKey] = {
    status: 201,
    body: responseBody,
  };
  writeStorageRaw(JSON.stringify(state));

  return { status: 201, body: responseBody };
}

export function editCartItem(input: {
  itemId: string;
  config: ItemConfig;
  quantity: number;
  expectedVersion: number;
}): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  if (syncExpirations(state, serverNowMs)) {
    writeStorageRaw(JSON.stringify(state));
  }

  if (input.expectedVersion !== state.version) {
    return conflictResponse(state, serverTime);
  }

  const targetIndex = state.cart.findIndex((item) => item.id === input.itemId);
  if (targetIndex === -1) {
    return {
      status: 404,
      body: {
        error: 'Cart item not found.',
        code: 'NOT_FOUND',
        serverTime,
      },
    };
  }

  const existing = state.cart[targetIndex];
  if (existing.status === 'expired') {
    return {
      status: 410,
      body: {
        error: 'Reservation has expired.',
        code: 'RESERVATION_EXPIRED',
        cartItems: activeItemsOf(state),
        remainingStock: computeRemainingStock(state),
        version: state.version,
        serverTime,
      },
    };
  }

  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 3) {
    return {
      status: 422,
      body: {
        error: 'Quantity must be an integer between 1 and 3.',
        code: 'INVALID_QUANTITY',
        serverTime,
      },
    };
  }

  const violations = validate(
    input.config,
    MENU_FIXTURE.groups,
    MENU_FIXTURE.rules,
  );
  if (violations.length > 0) {
    return {
      status: 422,
      body: {
        error: 'Configuration violates menu rules.',
        code: 'VALIDATION_ERROR',
        violations,
        serverTime,
      },
    };
  }

  const availableAfterSold = getAvailableAfterSold(state.soldStock);
  const activeItems = activeItemsOf(state);
  const stockCheck = evaluateStock(
    availableAfterSold,
    activeItems,
    input.config,
    input.quantity,
    MENU_FIXTURE.groups,
    input.itemId,
  );

  if (!stockCheck.isAvailable) {
    return {
      status: 422,
      body: {
        error: stockCheck.shortageMessage ?? 'Insufficient stock.',
        code: 'INSUFFICIENT_STOCK',
        shortages: stockCheck.shortages,
        shortageMessage: stockCheck.shortageMessage,
        remainingStock: computeRemainingStock(state),
        serverTime,
      },
    };
  }

  const updatedItem: CartItemReservation = {
    ...existing,
    config: input.config,
    quantity: input.quantity,
  };
  state.cart[targetIndex] = updatedItem;
  state.version += 1;
  writeStorageRaw(JSON.stringify(state));

  return {
    status: 200,
    body: {
      item: updatedItem,
      cartItems: activeItemsOf(state),
      remainingStock: computeRemainingStock(state),
      version: state.version,
      serverTime,
    },
  };
}

export function removeCartItem(input: {
  itemId: string;
  expectedVersion: number;
}): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  if (syncExpirations(state, serverNowMs)) {
    writeStorageRaw(JSON.stringify(state));
  }

  if (input.expectedVersion !== state.version) {
    return conflictResponse(state, serverTime);
  }

  const targetIndex = state.cart.findIndex((item) => item.id === input.itemId);
  if (targetIndex === -1) {
    return {
      status: 404,
      body: {
        error: 'Cart item not found.',
        code: 'NOT_FOUND',
        serverTime,
      },
    };
  }

  state.cart.splice(targetIndex, 1);
  state.version += 1;
  writeStorageRaw(JSON.stringify(state));

  return {
    status: 200,
    body: {
      removedItemId: input.itemId,
      cartItems: activeItemsOf(state),
      remainingStock: computeRemainingStock(state),
      version: state.version,
      serverTime,
    },
  };
}

export function checkoutCart(input: {
  paymentMethod: 'card' | 'bkash' | 'cash';
  couponCode: string | null;
  idempotencyKey: string;
  expectedVersion: number;
}): ServerResult {
  const serverNowMs = getServerNowMs();
  const serverTime = getServerTimeIso(serverNowMs);
  const state = loadOrInitializeState();
  const expiredChanged = syncExpirations(state, serverNowMs);

  const cached = state.idempotency[input.idempotencyKey];
  if (cached) {
    if (expiredChanged) {
      writeStorageRaw(JSON.stringify(state));
    }
    return {
      status: cached.status,
      body: { ...cached.body, serverTime },
    };
  }

  if (expiredChanged) {
    writeStorageRaw(JSON.stringify(state));
  }

  if (input.expectedVersion !== state.version) {
    return conflictResponse(state, serverTime);
  }

  const activeItems = activeItemsOf(state);
  if (activeItems.length === 0) {
    return {
      status: 422,
      body: {
        error: 'No active cart reservations to checkout.',
        code: 'EMPTY_CART',
        cartItems: [],
        remainingStock: computeRemainingStock(state),
        version: state.version,
        serverTime,
      },
    };
  }

  // Convert reserved ingredients into permanently sold stock atomically
  const optionIngredients: Record<OptionId, Record<IngredientId, number>> = {};
  for (const group of MENU_FIXTURE.groups) {
    for (const option of group.options) {
      optionIngredients[option.id] = option.ingredients;
    }
  }

  const additionalSold: Record<IngredientId, number> = {};
  for (const item of activeItems) {
    for (const groupSelections of Object.values(item.config)) {
      if (!groupSelections) continue;
      for (const [optionId, qty] of Object.entries(groupSelections)) {
        if (qty <= 0) continue;
        const ingredients = optionIngredients[optionId];
        if (!ingredients) continue;
        for (const [ingredientId, perUnit] of Object.entries(ingredients)) {
          additionalSold[ingredientId] =
            (additionalSold[ingredientId] ?? 0) + perUnit * qty * item.quantity;
        }
      }
    }
  }

  for (const [ingredientId, qtySold] of Object.entries(additionalSold)) {
    const totalSold = (state.soldStock[ingredientId] ?? 0) + qtySold;
    const maxStock = MENU_FIXTURE.initialStock[ingredientId] ?? 0;
    if (totalSold > maxStock) {
      return {
        status: 422,
        body: {
          error: `Short: ${totalSold - maxStock} ${ingredientId}`,
          code: 'INSUFFICIENT_STOCK',
          remainingStock: computeRemainingStock(state),
          serverTime,
        },
      };
    }
  }

  for (const [ingredientId, qtySold] of Object.entries(additionalSold)) {
    state.soldStock[ingredientId] = (state.soldStock[ingredientId] ?? 0) + qtySold;
  }

  const normalizedCoupon =
    input.couponCode && input.couponCode.trim().length > 0
      ? input.couponCode.trim()
      : null;

  const pricing = priceCart(
    activeItems,
    MENU_FIXTURE,
    PROMO_CONFIG,
    serverTime,
    normalizedCoupon,
  );

  const lines: StoredOrderLine[] = activeItems.map((item) => {
    const { unitPricePoisha } = priceItemUnit(item.config, MENU_FIXTURE);
    return {
      qty: item.quantity,
      options: itemConfigToFlatOptions(item.config),
      unitPricePoisha,
      lineTotalPoisha: unitPricePoisha * item.quantity,
    };
  });

  const order: StoredOrder = {
    id: generateNextOrderId(state.orders),
    createdAt: serverTime,
    paymentMethod: input.paymentMethod,
    couponCode: normalizedCoupon,
    lines,
    pricing,
  };

  state.orders.push(order);
  state.cart = [];
  state.version += 1;

  const responseBody: Record<string, unknown> = {
    order,
    cartItems: [],
    remainingStock: computeRemainingStock(state),
    version: state.version,
    serverTime,
  };

  state.idempotency[input.idempotencyKey] = {
    status: 201,
    body: responseBody,
  };
  writeStorageRaw(JSON.stringify(state));

  return { status: 201, body: responseBody };
}

export function getOrders(): ServerResult {
  const serverTime = getServerTimeIso();
  const state = loadOrInitializeState();
  return {
    status: 200,
    body: {
      orders: state.orders,
      serverTime,
    },
  };
}
