# Computed Answers (`Q1`–`Q8`)

All answers below are produced directly by running the project's engines (`rulesEngine`, `stockEngine`, `pricingEngine`, `serverStore`, and `statsTools`) against [src/mocks/menuFixture.ts](src/mocks/menuFixture.ts) and [src/mocks/orders.seed.json](src/mocks/orders.seed.json).

## Command to Reproduce

```bash
npm run answers
```

This runs [src/__tests__/answers.test.ts](src/__tests__/answers.test.ts) via Vitest and prints the full JSON breakdown for `Q1` through `Q8`.

---

## Summary Table

| Question | Computed Answer |
| --- | --- |
| **Q1** | Maximum **2** units of item `C`; limited by **`cheese`** (3 units need `6` cheese, stock is `4` → `Short: 2 cheese`) |
| **Q2** | **`Toast` (1) + `Fried` (2) + `Tofu` (1)** (`0` extras, `0` sauce) = **`360.00` BDT** (`36000` poisha) |
| **Q3 (10:30, `MORNING15`)** | Subtotal **`1,140.00` BDT**, Discount (`C2`) **`150.00` BDT**, VAT **`49.50` BDT**, Payable **`1,040` BDT** |
| **Q3 (10:30, no coupon)** | Subtotal **`1,140.00` BDT**, Discount **`0.00` BDT**, VAT **`57.00` BDT**, Payable **`1,197` BDT** |
| **Q3 (11:30)** | Subtotal **`1,140.00` BDT**, Discount **`0.00` BDT** (`MORNING15` rejected), VAT **`57.00` BDT**, Payable **`1,197` BDT** |
| **Q4 (after `TC-10` at 11:30)** | Subtotal **`1,623.50` BDT**, Discount (`C1`) **`100.00` BDT**, VAT **`76.18` BDT**, Payable **`1,600` BDT** |
| **Q5** | `ORD-1001`: **339**, `ORD-1002`: **713**, `ORD-1003`: **1,271**, `ORD-1004`: **578**, `ORD-1005`: **866**, `ORD-1006`: **1,228** · **Total: `4,995` BDT** |
| **Q6** | **`Fried`** (`optionId: "fried"`) with **`10` units** (`2 + 4 + 4`) |
| **Q7** | **`card`** (**`2,145` BDT** vs `bkash` `1,579` BDT and `cash` `1,271` BDT) |
| **Q8** | **`3` orders** (`ORD-1001`, `ORD-1003`, `ORD-1005`); `ORD-1006` had `MORNING15` but was rejected (`13:10 Asia/Dhaka >= 11:00`) |

---

## Detailed Answers & Workings

### Q1. Maximum quantity of item C from an empty cart
- Item `C` (`Paratha x1`, `Fried x2`, `Tofu x1`, `Cheese x2`, `Baked Beans x1`, `Mushroom x1`, `Chili x1`) consumes per unit: `1 paratha` (stock 10), `2 egg` (stock 10), `1 tofu` (stock 5), `2 cheese` (stock 4), `1 beans` (stock 8), `1 mushroom` (stock 6).
- With `quantity = 2`: needs `4 cheese <= 4` (available).
- With `quantity = 3`: needs `6 cheese > 4` (`Short: 2 cheese`).
- **Answer:** Maximum **2** of item `C`, limited by **`cheese`**.

### Q2. Cheapest valid configuration & unit price
- Bread (`min 1`): `Toast` (`0` BDT)
- Eggs (`min 2, step 2`): `Fried x2` (`2 × 30 = 60` BDT)
- Protein (`min 1`): `Tofu x1` (`50` BDT)
- Extras (`min 0`): none (`0` BDT)
- Sauce (`min 0`): none (`0` BDT)
- Base (`250` BDT) + `0` + `60` + `50` = **`360.00` BDT** (`36000` poisha).

### Q3. Cart = `A x3` at `10:30` and `11:30` Asia/Dhaka (Step-by-Step)
1. **Item `A` unit price:**
   - Base (`25000`) + `Toast` (`0`) + `Scrambled x2` (`2 × 3500 = 7000`) + `Chicken Sausage x1` (`6000`) + `Ketchup` (`0`) = `38000` poisha (`380.00` BDT).
   - No extras (`P2 = 0`), eggs `< 4` & protein `< 2` (`P1 = 0`).
2. **Cart subtotal (`A × 3`):**
   - `3 × 38000 = 114000` poisha (**`1,140.00` BDT**).
   - Note: `C1` requires `>= 120000` poisha (`1,200` BDT), so `C1` is **not** eligible (`114000 < 120000`).
3. **At `10:30` Asia/Dhaka (with `MORNING15` entered):**
   - `10 < 11` → `MORNING15` (`C2`) is valid.
   - `15%` of `114000` = `17100` poisha, capped at `15000` poisha (**`150.00` BDT**).
   - Discounted subtotal = `114000 - 15000 = 99000` poisha (**`990.00` BDT**).
   - `5%` VAT = `roundHalfUp((99000 × 5) / 100)` = `4950` poisha (**`49.50` BDT**).
   - Payable = `roundHalfUp((99000 + 4950) / 100)` = `roundHalfUp(1039.50)` = **`1,040` BDT**.
   - *(Without a coupon at `10:30`: Discount `0.00`, VAT `5700` poisha = `57.00` BDT, Payable = **`1,197` BDT**.)*
4. **At `11:30` Asia/Dhaka (with `MORNING15` entered):**
   - `11 >= 11` → `MORNING15` is rejected (`"Valid only before 11:00 Asia/Dhaka"`).
   - `C1` is ineligible (`114000 < 120000`), so Discount = **`0.00` BDT**.
   - Discounted subtotal = `114000` poisha.
   - `5%` VAT = `(114000 × 5) / 100 = 5700` poisha (**`57.00` BDT**).
   - Payable = `roundHalfUp((114000 + 5700) / 100)` = **`1,197` BDT**.

### Q4. After `TC-10`, payable at `11:30` Asia/Dhaka
- `B` edited to `Omelette x1 + Fried x3`: unit subtotal `71500` poisha, `P1` 10% off (`7150`) → `64350` poisha (`643.50` BDT).
- `C x2`: `2 × 49000 = 98000` poisha (`980.00` BDT).
- Subtotal = `64350 + 98000 = 162350` poisha (`1,623.50` BDT).
- At `11:30`, `MORNING15` is rejected and `C1` (`10000` poisha = `100.00` BDT) applies (`162350 >= 120000`).
- Discounted subtotal = `152350` poisha; `5%` VAT = `roundHalfUp(7617.5) = 7618` poisha (`76.18` BDT).
- Payable = `roundHalfUp((152350 + 7618) / 100) = roundHalfUp(1599.68)` = **`1,600` BDT**.

### Q5. Payable of each seed order & total revenue
- `ORD-1001`: **`339` BDT** (`38000` subtotal − `5700` `C2` + `1615` VAT = `33915` poisha → `339`)
- `ORD-1002`: **`713` BDT** (`67950` subtotal + `3398` VAT = `71348` poisha → `713`)
- `ORD-1003`: **`1,271` BDT** (`136000` subtotal − `15000` `C2` + `6050` VAT = `127050` poisha → `1,271`)
- `ORD-1004`: **`578` BDT** (`55000` subtotal + `2750` VAT = `57750` poisha → `578`)
- `ORD-1005`: **`866` BDT** (`97000` subtotal − `14550` `C2` + `4123` VAT = `86573` poisha → `866`)
- `ORD-1006`: **`1,228` BDT** (`116950` subtotal − `0` + `5848` VAT = `122798` poisha → `1,228`)
- **Total revenue:** **`4,995` BDT**

### Q6. Best-selling option across seed orders
- `Fried` (`fried`): `ORD-1002` (`1 × 2 = 2`) + `ORD-1003` (`2 × 2 = 4`) + `ORD-1006` (`1 × 2 + 1 × 2 = 4`) = **`10` units**.

### Q7. Payment method with most revenue
- **`card`**: `339 + 578 + 1228 = 2,145` BDT (highest)
- `bkash`: `713 + 866 = 1,579` BDT
- `cash`: `1,271` BDT

### Q8. `MORNING15` usage across seed orders (Step-by-Step)
Four seed orders contain `"couponCode": "MORNING15"`, evaluated in `Asia/Dhaka` (`UTC+6`, valid strictly before `11:00:00`):
1. **`ORD-1001`** (`2026-11-20T09:15:00+06:00`, hour `9 < 11`) → **Applied** (`C2`, 15% of `38000` = `5700` poisha off).
2. **`ORD-1003`** (`2026-11-21T10:05:00+06:00`, hour `10 < 11`) → **Applied** (`C2`, 15% of `136000` = `20400`, capped at `15000` poisha off).
3. **`ORD-1005`** (`2026-11-22T08:50:00+06:00`, hour `8 < 11`) → **Applied** (`C2`, 15% of `97000` = `14550` poisha off).
4. **`ORD-1006`** (`2026-11-22T13:10:00+06:00`, hour `13 >= 11`) → **Rejected** (`"Valid only before 11:00 Asia/Dhaka"`). Its subtotal (`116950` poisha = `1,169.50` BDT) is also below `C1`'s `1,200.00` BDT threshold, so `0` discount applied.

*(Orders `ORD-1002` and `ORD-1004` had `couponCode: null`.)*
- **Total orders that actually received `MORNING15`:** **`3`**.
