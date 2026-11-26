# Architecture Checkpoints & Design Decisions

Short notes on why things were built the way they are.

Checkpoints

C1. Integer Money (poisha) & Hand Math for TC-06
JavaScript floats can drift when multiplying decimals like 0.15 or 0.05 (turning .5 into .499999... and dropping a poisha on rounding). To avoid that, src/engines/pricingEngine.ts does all math in integer poisha (1 BDT = 100 poisha) with half-up rounding: Math.floor((amountPoisha * percent + 50) / 100).

Check for TC-06:
- Plate B = 67950 poisha (679.50 BDT), Plate C x2 = 98000 poisha (980.00 BDT) -> Subtotal = 165950 poisha (1,659.50 BDT).
- At 10:59:59 Asia/Dhaka, MORNING15 (C2) saves 15% capped at 15000 poisha (150.00 BDT), beating C1 (10000 poisha).
- Discounted subtotal = 150950 poisha (1,509.50 BDT).
- 5% VAT = 7547.5 -> 7548 poisha (75.48 BDT).
- Payable = 150950 + 7548 = 158498 poisha -> 1,585 BDT.

C2. Sales Assistant Questions & Tool Functions
Gemini never sees raw orders. In src/assistant/geminiService.ts, the model can only call the 7 helper tools from src/assistant/statsTools.ts and format the numbers it gets back:

1. Total order count -> getTotalOrders(orders) -> { totalOrders }
2. Total revenue -> getTotalRevenue(orders) -> { totalRevenueBdt }
3. Best-selling item -> getBestSellingOption(orders, menu) -> { optionId, name, totalUnits }
4. Revenue by payment method -> getRevenueByPaymentMethod(orders) -> { card, bkash, cash }
5. Average order value -> getAverageOrderValue(orders) -> { averageOrderValueBdt }
6. Coupon usage count -> getCouponUsageCount(orders, couponCode) -> { count }
7. Orders & revenue for a day (YYYY-MM-DD, Asia/Dhaka) -> getOrdersByDate(orders, date) -> { date, orderCount, revenueBdt }

Decision Points

D1. Multi-Tab Stock Conflicts (409)
src/mocks/serverStore.ts keeps a version number in localStorage. Every cart or checkout call sends expectedVersion. If another tab changes stock first and bumps the version, the store rejects the stale request with 409 Conflict and returns the latest cart and stock snapshot. In src/hooks/useOrderBuilder.ts, we sync that new stock snapshot, keep all of the user's current selections and coupon input untouched, and show the updated shortage message so they don't lose their work.

D2. When Price Gets Locked
Prices stay live while building or editing (POST /api/price) and are locked at checkout (POST /api/checkout) using the server's clock. Locking at checkout makes sure time-based promos like MORNING15 (before 11:00 Asia/Dhaka) reflect the real payment time (TC-06 vs TC-07). Saving the full pricing snapshot directly inside each StoredOrder keeps past orders unchanged even if menu prices or rules change later.

D3. Reservation Expiry Mid-Edit
A 1-second timer synced with the server clock (plus a 410 guard on edit) catches when a 5-minute reservation expires while being edited. That cart item switches to Expired (Read-only) with Edit disabled and Remove still working. Instead of clearing the form, src/components/PricePreviewCard.tsx keeps the user's unsaved choices intact and shows a Re-add as New Item button to grab a fresh 5-minute reservation if stock is still available.

D4. Server Authority & Double-Click Safety
Order IDs (ORD-1007, etc.) and timestamps (Date.now() + 90_000) are generated only in src/mocks/serverStore.ts, never from the client's browser clock or input. To prevent duplicate submits from fast double-clicks on Add to Cart or Pay, src/hooks/useOrderBuilder.ts locks the button immediately and sends one idempotencyKey per action; the store replays the cached result if that key arrives twice.

D5. Handling Missing Customer Data Safely
Since stored orders have no customer names, phone numbers, or accounts, asking "Who is our best customer?" can't be answered from our data. Because Gemini only has aggregate stats tools and SALES_ASSISTANT_SYSTEM_INSTRUCTION explicitly forbids guessing missing fields, the assistant replies clearly that customer identities aren't stored instead of making up a name.

D6. Saved Order JSON Shape
Orders stored in localStorage and downloaded via orders.json (src/utils/ordersExport.ts) follow:
- Wrapper: { schemaVersion: 1, currency: "BDT", exportedAt, orders }
- Per order (StoredOrder): { id, createdAt, paymentMethod, couponCode, lines, pricing }
- Each line keeps unit/line totals in integer poisha, while pricing stores subtotalPoisha, appliedPromo, rejectedCoupons, discountPoisha, discountedSubtotalPoisha, vatPoisha, and whole-rounded payableBdt. Recording couponCode and rejectedCoupons keeps audit details intact even when a coupon fails (like MORNING15 after 11:00).
