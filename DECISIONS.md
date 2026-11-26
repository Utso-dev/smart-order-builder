# Architecture Checkpoints & Design Decisions

Short notes explaining the main choices behind the project.

## Checkpoints

### C1. Integer Money (`poisha`) & Hand Math for `TC-06`
JavaScript floats can drift when multiplying decimals like `0.15` or `0.05` (turning `.5` into `.499999...` and dropping a poisha on rounding). To avoid that, `src/engines/pricingEngine.ts` keeps all calculations in integer `poisha` (`1 BDT = 100 poisha`) using half-up rounding: `Math.floor((amountPoisha * percent + 50) / 100)`.

Check for `TC-06`:
- Plate B = `67950` poisha (`679.50` BDT), Plate C x2 = `98000` poisha (`980.00` BDT) -> Subtotal = `165950` poisha (`1,659.50` BDT).
- At `10:59:59` Asia/Dhaka, `MORNING15` (`C2`) applies 15% capped at `15000` poisha (`150.00` BDT), beating `C1` (`10000` poisha).
- Discounted subtotal = `150950` poisha (`1,509.50` BDT).
- 5% VAT = `7547.5` -> `7548` poisha (**75.48 BDT**).
- Payable = `150950 + 7548 = 158498` poisha -> **1,585 BDT**.

### C2. Sales Assistant Questions & Tool Functions
Gemini never sees raw order records. In `src/assistant/geminiService.ts`, it can only call the 7 helper tools in `src/assistant/statsTools.ts` and summarize what those tools return:

1. Total order count -> `getTotalOrders(orders)` -> `{ totalOrders }`
2. Total revenue -> `getTotalRevenue(orders)` -> `{ totalRevenueBdt }`
3. Best-selling item -> `getBestSellingOption(orders, menu)` -> `{ optionId, name, totalUnits }`
4. Revenue by payment method -> `getRevenueByPaymentMethod(orders)` -> `{ card, bkash, cash }`
5. Average order value -> `getAverageOrderValue(orders)` -> `{ averageOrderValueBdt }`
6. Coupon usage count -> `getCouponUsageCount(orders, couponCode)` -> `{ count }`
7. Orders & revenue on a date (`YYYY-MM-DD`, Asia/Dhaka) -> `getOrdersByDate(orders, date)` -> `{ date, orderCount, revenueBdt }`

## Decision Points

### D1. Multi-Tab Stock Conflicts (`409`)
`src/mocks/serverStore.ts` tracks a `version` number in `localStorage`, and every cart or checkout call sends `expectedVersion`. If another tab updates stock first and increments the version, the store returns `409 Conflict` with the latest cart and stock snapshot. In `src/hooks/useOrderBuilder.ts`, we sync that updated stock, keep the user's current builder selections and coupon input intact, and display the latest shortage message so their edits aren't lost.

### D2. When Price Gets Locked
Prices stay live while configuring items (`POST /api/price`) and are **locked at checkout** (`POST /api/checkout`) using the server's clock. Locking at checkout ensures time-sensitive promos like `MORNING15` (before 11:00 Asia/Dhaka) match the actual payment time (`TC-06` vs `TC-07`). Saving the computed `pricing` snapshot on each `StoredOrder` keeps past orders fixed even if menu prices or rules change later.

### D3. Reservation Expiry Mid-Edit
A 1-second server-synced timer (plus a `410` guard on edit) detects when a 5-minute hold expires while the user is editing it. That cart item switches to `Expired (Read-only)` with Edit disabled and Remove enabled. Instead of resetting the builder, `src/components/PricePreviewCard.tsx` preserves the user's unsaved choices and offers a **Re-add as New Item** button to create a new 5-minute reservation if stock permits.

### D4. Server Authority & Double-Click Safety
Order IDs (`ORD-1007`, etc.) and timestamps (`Date.now() + 90_000`) are generated only in `src/mocks/serverStore.ts`, never trusted from the client clock. To block duplicate submissions from rapid clicks on Add to Cart or Pay, `src/hooks/useOrderBuilder.ts` disables the button right away and attaches a per-attempt `idempotencyKey`; the store replays the cached response if the same key arrives again.

### D5. Handling Missing Customer Data Safely
Stored orders contain no customer names, phone numbers, or account records, so questions like "Who is our best customer?" cannot be answered from the dataset. Since Gemini only receives aggregate tool functions and `SALES_ASSISTANT_SYSTEM_INSTRUCTION` explicitly prohibits guessing unavailable fields, the assistant clearly states that customer details are not stored instead of making up a name.

### D6. Saved Order JSON Shape
Orders saved in `localStorage` and exported as `orders.json` (`src/utils/ordersExport.ts`) use:
- Export wrapper: `{ schemaVersion: 1, currency: "BDT", exportedAt, orders }`
- Per order (`StoredOrder`): `{ id, createdAt, paymentMethod, couponCode, lines, pricing }`
- Each `line` keeps `unitPricePoisha` and `lineTotalPoisha` in integer `poisha`, while `pricing` records `subtotalPoisha`, `appliedPromo`, `rejectedCoupons`, `discountPoisha`, `discountedSubtotalPoisha`, `vatPoisha`, and whole-rounded `payableBdt`. Storing both `couponCode` and `rejectedCoupons` preserves the full audit trail even when a coupon fails (such as `MORNING15` after 11:00).
