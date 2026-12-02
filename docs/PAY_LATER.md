# Ride now, pay later (bank-funded)

**Status:** built and tested against the simulated *Test Bank* (backend: 26 automated tests). No real bank is connected. Do not switch it on for the public until the go-live gates below are met. The bank-facing specification is in `PAY_LATER_BANK_API_SPEC.md`.

## How it works
1. **Offers.** A partner bank publishes a `DEFERRED_PAYMENT` offer (fee %, repay days, max limit). The Home screen shows a carousel of live offers, **best (lowest) fee first**.
2. **Eligibility.** The customer enters their account number at the partner bank and agrees on screen. The number (with name, phone and email) goes only to the bank; we keep the last 4 digits. For OTP banks (the default) the bank texts a one-time code to the phone on that account and the customer types it (3 tries). The answer is stored as a `BankCreditLine` (valid 24 h, or whatever the bank says). Admin sets, per bank, the verification mode (OTP or NONE) and the bank's 3-digit CBN code for the check-digit test.
3. **Booking.** "Pay later · {bank}" appears in the payment selector only for customers with an eligible line. When the ride is requested, the bank is asked to **reserve** the fare *before* the ride exists. A decline or outage means no ride is created and the customer picks another way to pay.
4. **Completion.** The driver is credited their earnings exactly like a wallet fare, the rider pays nothing, and the final fare is **confirmed** to the bank. The driver app shows "Bank pay later (no cash)".
5. **Cancellation.** The hold is **released**. A reconcile job (every 2 minutes) releases stale holds and retries failed confirmations; after 5 failures a reservation goes to `REVIEW`.
6. **Settlement.** The bank pays Runserv. Admin → Banks → *Ride now, pay later* shows what each bank owes and records the bank's payment reference ("Mark paid").

## Admin
Admin → Banks → **Ride now, pay later**: master switch (off = no offers, no new pay-later bookings; trips in progress finish normally), Test Bank on/off, and the "what each bank owes" table. The switch is stored in `SystemSettings` (`bank_pay_later_enabled`); until it is set, `BANK_CREDIT_OFFERS_ENABLED` is the default. It also governs the other credit-type offers.

## Test Bank
Account step: any 10 digits work (not starting `000`, which means "no such account"); the one-time code is always `123456`. Plus-address the customer's email: `+decline` refused, `+limited` ₦10,000 limit, `+error` the bank is "down". Everyone else: ₦50,000 (the offer's max limit). Create it with one click in the admin page. **Pause it before real customers use the app.**

## Plugging in a real bank (about a day once you have their API)
1. Copy `backend/src/services/payLater/adapters/testBank.adapter.js` and implement the four calls (`checkEligibility`, `reserve`, `confirm`, `release`) against the bank's API. The contract is documented at the top of that file. `reference` is an idempotency key: the same reference must never reserve twice.
2. Register it in `adapters/index.js`.
3. Create the bank in Admin → Bank partners, set its `payLaterAdapter` to your key, add the agreement, a campaign and a `DEFERRED_PAYMENT` offer with the fee, repay days and max limit.
4. Nothing in the app changes.

## Go-live gates (not code)
- A signed agreement and API specification from the bank, and a Nigerian fintech lawyer's review of the structure (the bank must remain the lender).
- Runserv credits the driver at completion and the bank pays later: you carry that short-term exposure. Agree caps and a settlement cycle with the bank.
- Disable the Test Bank. Set up a payment reference convention for "Mark paid".

## Known limits (v1)
- Rides and deliveries are both supported. Pay later is deliberately never combined with a company-paid trip: one payer per trip, so nobody is charged twice. The delivery partner app does not show the payment method yet, so couriers rely on the notification that says not to collect cash.
- A failed or returned parcel is sent to `REVIEW` for a person to decide; it is not auto-charged or auto-released.
- If the final fare is higher than the bank will accept, the confirmation retries, then goes to `REVIEW` for manual handling.
- **Database:** the migration is `backend/prisma/migrations/20261201090000_pay_later/migration.sql`. Run it in the Supabase SQL editor (safe to run twice), then record it with `pnpm prisma migrate resolve --applied 20261201090000_pay_later`, then `pnpm prisma generate`. Check history first with `pnpm prisma migrate status`; never run `prisma migrate dev` against this database.

## Safety controls (all fail closed)
| Risk | Control |
|---|---|
| Runserv credits drivers before the bank pays | **Exposure cap per bank** (what it may owe or hold at once; no cap = no trips). A booking that would pass the cap is refused. The cap check and the intent are one locked step, so two simultaneous bookings cannot both slip through. |
| Bank is slow to pay | **Settlement days.** If the oldest unpaid trip is older than this, the bank is paused for new trips and hidden from customers. |
| Fare ends higher than estimated | The bank is asked to hold the **fare plus a buffer** (default 20%, `PAYLATER_RESERVE_BUFFER`, never above the per-trip cap). The bank is only ever asked to confirm what it agreed to hold; any excess is recorded as a **shortfall** for staff. |
| One big or odd trip | **Per-trip maximum** per bank; one or two open pay-later trips per customer. |
| Marking a bank as paid by mistake | "Mark paid" needs the bank's reference (usable once) and the **exact amount**, which must equal the trips it covers. A bank's own `settlement.paid` notice is matched trip by trip. |
| Crash between the bank and our database | The **intent is written before the bank is called**. Stale intents are released by the reconcile job; failures retry, then go to `REVIEW`. |
| Switch affecting other offers | Pay later has **its own switch** (`bank_pay_later_enabled`, default env `PAYLATER_ENABLED`). It never reads or changes `BANK_CREDIT_OFFERS_ENABLED`, and pay-later offers never appear in the generic Offers list. |
| Forged or replayed bank messages | Response box: per-bank secret, HMAC signature, 5-minute window, one-time `eventId`, a bank can only answer its own requests. |

## Testing the response box with Test Bank
Use an email like `ada+async@gmail.com`: Test Bank answers about 6 seconds later (the app shows "Waiting for Test Bank", then a notification). To test the real signed endpoint, POST a body with `event: "eligibility.decided"` to `/api/bank-webhooks/{bankId}/pay-later` with the two signature headers described in `PAY_LATER_BANK_API_SPEC.md`.

## Not built yet
A generic HTTP adapter that implements the specification for a bank that adopts it as is (a bank with its own API needs its own small adapter), the daily statement import, and showing the payment method in the delivery partner app.
