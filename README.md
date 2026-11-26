# Smart Order Builder — Build Your Breakfast

A React 18+ + TypeScript (strict) order configurator with data-driven rules, shared ingredient stock reservations, integer-poisha pricing, an MSW v2 mock backend, and a Gemini function-calling Sales Assistant.

## Setup & Commands

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables for the live Sales Assistant (optional for tests, which mock the SDK):
   ```bash
   cp .env.example .env.local
   # Set VITE_GEMINI_API_KEY=<your-google-ai-studio-key>
   ```
3. Run the development server (with MSW browser worker):
   ```bash
   npm run dev
   ```
4. Run all automated tests (single command, covers `TC-01`–`TC-20` + unit/integration suites):
   ```bash
   npm test
   ```
5. Compute and print the verified Section 10 answers (`Q1`–`Q8`):
   ```bash
   npm run answers
   ```
6. Production typecheck/build and lint:
   ```bash
   npm run build
   npm run lint
   ```

---

## Architecture Overview

### Pure Domain Engines (`src/engines/`)
- **`rulesEngine.ts` (`validate`)**: Evaluates all group constraints (`min`, `max`, `step`, `maxDistinct`, `maxPerOption`) and cross-group rules (`requires`, `excludes`, `overrideLimit`) purely from the menu schema and returns every violation (`{ id, message }`).
- **`stockEngine.ts` (`evaluateStock`)**: Tracks shared ingredient consumption across `active` cart reservations plus `currentConfig * itemQuantity`, computes `maxAddablePerOption` (`Infinity` for zero-ingredient options), supports net-difference editing via `editingItemId`, and formats `"Short: <missing> <ingredient>"`.
- **`pricingEngine.ts` (`priceItemUnit`, `priceCart`, `roundHalfUp`)**: Executes all intermediate math in integer `poisha` (`1 BDT = 100 poisha`) across Steps 1–6 (`P2` extras deal → `P1` combo → `C1` vs `C2` cart discount in `Asia/Dhaka` → 5% VAT half-up → whole-BDT payable).

### Mock Backend & Persistence (`src/mocks/`)
- **`serverStore.ts` & `handlers.ts`**: MSW v2 stateful store backed by `localStorage`. Runs server clock `90_000` ms ahead of `Date.now()`, seeds and prices `orders.seed.json` on first load, enforces `expectedVersion` optimistic concurrency (`409 Conflict`), deduplicates `POST /api/cart/reserve` and `POST /api/checkout` via `idempotencyKey`, expires cart holds after 5 minutes (`300_000` ms), and simulates `200–1500ms` latency + `15%` random `500` failures on `POST /api/price`.

### Modular Client Layers (`src/api/`, `src/hooks/`, `src/components/`, `src/utils/`)
- **`src/api/orderApi.ts`**: Typed fetch wrappers for menu, orders, cart mutations, and checkout.
- **`src/utils/builderDraft.ts`, `money.ts`, `ordersExport.ts`**: Draft `localStorage` persistence, currency formatting, and `orders.json` export serializer.
- **`src/hooks/useServerCart.ts`**: Hydrates `/api/menu` and `/api/orders`, syncs `clockOffset` (+90s), ticks 5-minute reservation expiry, and applies atomic snapshots.
- **`src/hooks/useBuilderDraft.ts`**: Persists draft selections in `localStorage` and computes live `validate` + net-difference `evaluateStock` results.
- **`src/hooks/useOrderBuilder.ts`**: Combines `useServerCart`, `useBuilderDraft`, and UI state to coordinate idempotent reserve, edit, remove, and checkout calls with `409` conflict recovery.
- **`src/components/`**: `BuilderPanel.tsx`, `PricePreviewCard.tsx` (`300ms` debounce + `AbortController` + monotonic request ID), `CartPanel.tsx`, `OrdersHistoryModal.tsx`, and `SalesAssistant.tsx`.

### Sales Assistant (`src/assistant/`)
- **`statsTools.ts`**: Seven pure analytics functions (`getTotalOrders`, `getTotalRevenue`, `getBestSellingOption`, `getRevenueByPaymentMethod`, `getAverageOrderValue`, `getCouponUsageCount`, `getOrdersByDate`) operating directly on live `StoredOrder[]` and `MenuFixture`.
- **`geminiService.ts`**: Declares all 7 tools to `@google/genai`, runs the `functionCall` → `functionResponse` loop without sending raw order rows to Gemini, caches the working Flash model across turns after handling `404`/`503` model fallback, and maps key/quota/network errors cleanly.

---

## Key Trade-Offs & Notes
- **Server-state persistence in `localStorage`**: Chosen over in-memory globals so refreshes (`Part G`) and multi-tab `409 Conflict` checks (`D1`) work realistically with zero backend.
- **Model fallback list in `geminiService.ts`**: Uses `gemini-2.5-flash` first with automatic fallback (`gemini-3.5-flash-lite`, `gemini-3.8-flash`, etc.) and session caching so new free-tier API keys facing `404` deprecation or `503` demand spikes still respond quickly.
- **Unfinished items**: None from Parts A–G; all mandatory features, bonus multi-tab/refresh persistence, acceptance tests (`TC-01`–`TC-20`), `ANSWERS.md`, and `DECISIONS.md` are complete.
- **Actual hours spent**: ~6 hours (domain engines & tests ~1.5h, MSW store & concurrency ~1.5h, UI & race-safety ~1.5h, Sales Assistant & docs/verification ~1.5h).
