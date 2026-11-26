# Computed Answers (`Q1`–`Q8`)

Verified against the project's pricing, rules, stock, and analytics engines via `npm run answers` ([src/__tests__/answers.test.ts](src/__tests__/answers.test.ts)).

## Q1. Maximum quantity of item C (empty cart)
- **Max quantity:** `2`
- **Limiting ingredient:** `cheese` (each C needs 2 cheese; stock is 4, so 3 units need 6 -> `Short: 2 cheese`)

## Q2. Cheapest valid configuration & unit price
- Config: `Toast` (1) + `Fried` (2) + `Tofu` (1), with no extras or sauce
- **Unit price:** `360.00 BDT` (`250` base + `0` + `60` + `50` = `36000` poisha)

## Q3. Cart = `A × 3` at `10:30` and `11:30` Asia/Dhaka
Unit price of `A` = `380.00 BDT` (`250` base + `70` Scrambled x2 + `60` Chicken Sausage). Subtotal for 3 = `1,140.00 BDT` (`114000` poisha, below `C1`'s `1,200 BDT` minimum).

- **At `10:30` with `MORNING15`:**
  - `MORNING15` (`C2`) applies: 15% of `114000` = `17100` -> capped at `150.00 BDT` (`15000` poisha)
  - Discounted subtotal = `990.00 BDT`, 5% VAT = **49.50 BDT**, Payable = **1,040 BDT**
- **At `10:30` without coupon:**
  - Discount = `0.00 BDT`, 5% VAT = **57.00 BDT**, Payable = **1,197 BDT**
- **At `11:30` with `MORNING15`:**
  - `MORNING15` rejected (only valid before `11:00` Asia/Dhaka), `C1` ineligible
  - Discount = `0.00 BDT`, 5% VAT = **57.00 BDT**, Payable = **1,197 BDT**

## Q4. Cart after `TC-10` at `11:30` Asia/Dhaka
- `B` edited (`Omelette x1 + Fried x3`) = `715.00 BDT` before `P1`, 10% `P1` off = `643.50 BDT`
- `C x 2` = `980.00 BDT` -> Subtotal = `1,623.50 BDT` (`162350` poisha)
- At `11:30`, `MORNING15` is rejected and `C1` applies (`100.00 BDT` off)
- Discounted subtotal = `1,523.50 BDT`, 5% VAT = **76.18 BDT**, Payable = **1,600 BDT**

## Q5. Payable per seed order & total revenue
- `ORD-1001`: `339 BDT`
- `ORD-1002`: `713 BDT`
- `ORD-1003`: `1,271 BDT`
- `ORD-1004`: `578 BDT`
- `ORD-1005`: `866 BDT`
- `ORD-1006`: `1,228 BDT`
- **Total revenue:** `4,995 BDT`

## Q6. Best-selling option across seed orders
- **Fried** (`fried`) with **10 units** (`2` in `ORD-1002` + `4` in `ORD-1003` + `4` in `ORD-1006`)

## Q7. Payment method with most revenue
- **card:** `2,145 BDT` (highest: `339 + 578 + 1,228`)
- `bkash`: `1,579 BDT` (`713 + 866`)
- `cash`: `1,271 BDT`

## Q8. Orders where `MORNING15` actually applied
- **Applied count:** `3` orders (`ORD-1001` at `09:15`, `ORD-1003` at `10:05`, `ORD-1005` at `08:50` Asia/Dhaka)
- `ORD-1006` had `"MORNING15"` entered at `13:10` Asia/Dhaka, so it was rejected (`>= 11:00`) and received `0` discount.
