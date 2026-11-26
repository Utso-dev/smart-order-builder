# Architecture Checkpoints & Design Decisions

---

## Checkpoints

### Checkpoint C1 — Floating-Point Risk in `TC-06` & Hand Calculation of `75.48` VAT
Storing prices like `679.50` as IEEE-754 JavaScript `number` floats introduces binary representation error whenever decimals such as `0.10`, `0.15`, or `0.05` are multiplied or summed repeatedly—for example, `(amount * 0.15)` can evaluate to `.499999999999` instead of `.5`, causing `Math.floor(x + 0.5)` to round down by 1 poisha at boundaries. To eliminate drift, `src/engines/pricingEngine.ts` keeps every intermediate price, discount, and percentage step in integer `poisha` (`1 BDT = 100 poisha`) using exact integer arithmetic (`Math.floor((amountPoisha * percent + 50) / 100)`).

Hand calculation for `TC-06`:
1. Item `B` = `67950` poisha (`679.50` BDT); Item `C × 2` = `2 × 49000 = 98000` poisha (`980.00` BDT) → Cart subtotal = `165950` poisha (`1,659.50` BDT).
2. At `10:59:59` Asia/Dhaka, `MORNING15` (`C2`) gives `15%` of `165950` = `24892.5`, capped at `15000` poisha (`150.00` BDT), beating `C1` (`10000` poisha).
3. Discounted subtotal = `165950 - 15000 = 150950` poisha (`1,509.50` BDT).
4. `5%` VAT = `150950 × 5 / 100 = 7547.5` poisha → rounded half-up = `7548` poisha = **`75.48` BDT**.
5. Payable = `roundHalfUp((150950 + 7548) / 100) = roundHalfUp(1584.98)` = **`1,585` BDT**.

---

### Checkpoint C2 — Supported Sales Assistant Questions & Tool Signatures
The Sales Assistant (`src/assistant/statsTools.ts` and `src/assistant/geminiService.ts`) never receives raw order records; Gemini only selects from these 7 declared `FunctionDeclaration` tools and formats the returned aggregates:

1. *"How many orders are there?"* → `getTotalOrders()` (`orders: StoredOrder[]`) → `{ totalOrders: number }`
2. *"What is the total revenue?"* → `getTotalRevenue()` (`orders: StoredOrder[]`) → `{ totalRevenueBdt: number }`
3. *"What is our best-selling option?"* → `getBestSellingOption()` (`orders: StoredOrder[], menu: MenuFixture`) → `{ optionId: string | null; name: string | null; totalUnits: number }`
4. *"What is the revenue by payment method?"* → `getRevenueByPaymentMethod()` (`orders: StoredOrder[]`) → `{ card: number; bkash: number; cash: number }`
5. *"What is the average order value?"* → `getAverageOrderValue()` (`orders: StoredOrder[]`) → `{ averageOrderValueBdt: number }`
6. *"How many orders actually used coupon X?"* → `getCouponUsageCount({ couponCode: string })` (`orders: StoredOrder[], couponCode: string`) → `{ count: number }`
7. *"How many orders and revenue on YYYY-MM-DD?"* → `getOrdersByDate({ date: string })` (`orders: StoredOrder[], date: string` in `Asia/Dhaka` `UTC+6`) → `{ date: string; orderCount: number; revenueBdt: number }`

---

## Decision Points

### D1 — Multi-Tab Stock Conflict While Saving Edits
Every cart mutation (`/api/cart/reserve`, `/api/cart/edit`, `/api/cart/:itemId`, `/api/checkout`) sends the client's `expectedVersion` to `src/mocks/serverStore.ts`, which persists the shared state in `localStorage`. When Tab B takes the last eggs and increments `version`, Tab A's stale `expectedVersion` triggers an HTTP `409 Conflict` (`VERSION_CONFLICT`) containing the latest `cartItems`, `remainingStock`, `version`, and `serverTime`. In `src/context/OrderBuilderContext.tsx` and `src/state/orderBuilderReducer.ts`, Tab A keeps the user's current `config`, `quantity`, and `couponCode` untouched, syncs the latest cart and stock pool, re-runs `evaluateStock`, and displays a conflict banner showing the exact updated shortages so nothing the user typed is lost.

### D2 — When Price Is Locked
Prices are previewed dynamically via `POST /api/price` while configuring or holding items in the cart, and **locked at checkout** (`POST /api/checkout`) using the mock server's authoritative `serverTime`. Locking at checkout rather than at "Add to Cart" keeps promotions honest to the moment of payment and matches `TC-06` and `TC-07`, where `MORNING15` applies at `10:59:59` Asia/Dhaka and is rejected once the clock reaches `11:00:00`. Because `serverStore.ts` computes the final `PricingBreakdown` inside `checkoutCart` at `serverTime` and saves it on the `StoredOrder`, past orders remain immutable even if menu prices or promos later change.

### D3 — Reservation Expiry Mid-Edit
When the server-synced 1-second timer (or a `410 RESERVATION_EXPIRED` edit response) detects that the item currently open for editing has crossed its 5-minute `expiresAt`, the UI marks that cart row `Expired (Read-only)` with Edit disabled and Remove enabled. Instead of wiping the builder, `BuilderPanel.tsx` keeps all of the user's unsaved selections and quantity intact and displays an amber alert banner explaining that the hold expired. That banner (and the primary submit button) offers a one-click **Re-add as New Item** action that reserves the preserved configuration as a fresh 5-minute reservation if stock allows.

### D4 — Order ID, Timestamp Authority, and Double-Click Prevention
The mock server (`src/mocks/serverStore.ts`) is the sole authority for generating sequential order IDs (`ORD-1007`, etc.) and `createdAt` timestamps from `Date.now() + 90_000`, so the client cannot forge `MORNING15` eligibility by changing the browser clock. To prevent double-clicks on **Pay** (and **Add to Cart**), `OrderBuilderContext.tsx` immediately disables the button with a loading state (`isCheckingOut`) and attaches a UUID `idempotencyKey` generated once per logical submission attempt. On the server, `checkoutCart` checks `state.idempotency[idempotencyKey]` before mutating stock or version, guaranteeing at-most-once order creation even under retries.

### D5 — Refusing Unavailable Customer Questions Without Hallucination
When staff ask *"Who is our best customer?"*, the assistant never sends raw order records to Gemini and only exposes aggregate statistics tools that contain zero customer fields. `SALES_ASSISTANT_SYSTEM_INSTRUCTION` in `src/assistant/geminiService.ts` explicitly instructs the model to answer strictly from tool outputs and, whenever asked for unavailable fields such as customer identities, to state that customer details are not stored in order records and never invent a name. Even if the model were prompted to guess, it has no access to order-level PII or external context to fabricate from.

### D6 — Stored Order JSON Shape
Stored orders in `localStorage` and exported via **Download orders.json** (`src/utils/ordersExport.ts`) follow `OrdersExportDocument`: `{ schemaVersion: 1, currency: "BDT", exportedAt: string, orders: StoredOrder[] }`. Each `StoredOrder` stores `{ id, createdAt, paymentMethod, couponCode, lines, pricing }`, where each `line` holds `{ qty, options, unitPricePoisha, lineTotalPoisha }` in integer poisha and `pricing` holds `{ subtotalPoisha, appliedPromo, rejectedCoupons, discountPoisha, discountedSubtotalPoisha, vatPoisha, payableBdt }`. All intermediate amounts use integer `poisha`, final `payableBdt` is rounded half-up to whole `BDT`, `couponCode` preserves the raw code entered (`string | null`), and rejected coupons (such as `MORNING15` after `11:00` Asia/Dhaka) are recorded in `pricing.rejectedCoupons` as `{ code, reason }` even when another promo or no discount applied.
