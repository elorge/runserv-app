# Fleet commission and payout

How a fare becomes a fleet payment, and what must be true before Runserv marks a statement PAID. Everything here is enforced in code (`backend/src/services/fleet.service.js`, `backend/src/utils/money.js`, `backend/src/services/fleetCompliance.js`) and covered by `tests/fleetService.test.js`, `tests/fleetVerificationGate.test.js`, `tests/fleetEarningsAndDisplay.test.js`, `tests/fleetEarningsGuard.test.js` and `tests/fleetAffiliation.test.js`, `tests/fleetLinkCode.test.js` and `tests/fleetAssignWithCode.test.js`.

> **Business inputs still needed.** The code carries a default commission of 10% and a 7-day settlement term. These are placeholders until Runserv's commercial team signs off the real rates per fleet. Staff change them per fleet (`PUT /api/admin/fleet/partners/:id/terms`, audited with before/after values). Rates are capped at 60%.

## 1. Who can earn through a fleet
- A fleet is dispatchable only when its status is ACTIVE **and** `verificationStatus` is VERIFIED (reason code `FLEET_NOT_VERIFIED`). Runserv staff verify the fleet.
- Each vehicle needs approved documents (insurance, roadworthiness, and permit where configured) and must be ACTIVE. Each driver needs an approved profile and an active assignment to the fleet and a compatible vehicle. These are checked at assignment and again at go-online and accept.

## 2. Commission per trip
When a ride or delivery completes for a driver with an ACTIVE fleet assignment, one `FleetTrip` is recorded (once per ride/delivery):

| Field | Meaning |
|---|---|
| `fareAmount` | The fare for the trip |
| `platformFeeAmount` | Runserv commission = fare × the fleet's `commissionRate`, in whole minor units (kobo), rounded half up |
| `fleetNetAmount` | fare − platform fee (for a **cash** trip: minus the platform fee, see section 2b) |
| `collectedInCash` | true when the rider paid the driver in cash |

The rate used is the fleet's rate at completion time. Changing a rate affects only later trips. All arithmetic uses integer minor units, so no floating-point drift.

Worked example: fare ₦3,333.33 at 10% → fee ₦333.33 (333,333 kobo × 0.10 = 33,333.3 → 33,333 kobo), net ₦3,000.00.

## 2a. Who is paid for a fleet trip: the fleet, once

A trip done by a driver or courier on an **ACTIVE fleet assignment** is paid to the **fleet**, through the settlement statement. The driver's own Runserv wallet is **not** credited for that trip. (Before this rule the wallet was credited with the normal driver earnings and the fleet was also paid, so a wallet-paid fare was paid out twice.)

- The decision is made once, at completion, by `backend/src/services/fleetEarnings.js` (`routeEarnings`), inside the same database transaction as the completion. It is recorded in the trip's outbox event (`fleetAssignmentId`), and the `FleetTrip` is written against that same assignment even if the assignment ends a moment later.
- It covers every earnings credit: ride and delivery completion (wallet and bank pay-later), online-wallet payment before completion, and company-billed trips (instant payout and invoice payout skip fleet trips because `earnerUserId` is cleared). `tests/fleetEarningsGuard.test.js` fails if a new earnings credit is added without the check.
- A driver cannot be assigned to a fleet vehicle while on a trip, so the routing cannot change under a trip already underway (ending an assignment mid-trip was already refused).
- **No wallet float for fleet drivers.** A fleet driver or courier can accept jobs with a zero wallet balance. The normal minimum-balance rule is skipped for them because their earnings are not paid into the wallet and Runserv's commission is withheld from the fleet's settlement instead.
- Driver and courier earnings screens list fleet trips with `paidToFleet: true` and do not count them as money received.
- To change the commercial model, change `fleetEarnings.js` and `recordFleetTrip`, not the controllers.

## 2b. Cash trips: the commission is netted, no negative wallets

When the rider pays cash, the driver collects the whole fare, so the fleet already holds it and Runserv has received nothing. Runserv's share is therefore taken from the fleet's statement:

- The trip is recorded with `collectedInCash = true` and `fleetNetAmount = −platformFeeAmount`. Whether a trip was cash is read from its `Payment` row, so repairs and retries decide the same way.
- Statement: **net = fares − fees − cash already collected + adjustments**. A non-cash trip adds fare − fee; a cash trip adds −fee. The statement shows the cash line (`cashCollectedAmount`) so the figures reconcile on screen.
- Driver wallets never go negative (the wallet layer, ledger reconciliation and `wp01WalletGuard` all rely on that). The fleet, not the driver, is the contracting party that owes the commission.
- **Carry-forward is automatic.** A statement always starts where the fleet's previous live statement ended, so any trips left over (for example a period that was refused) are included and netted against the new period's earnings. If a period's cash commission is larger than what the fleet earned, creating the statement is refused with `FLEET_OWES_RUNSERV` (409) and the amount owed; nothing is written and those trips roll into the next statement. If the fleet pays what it owes by transfer, record it as a **positive adjustment** on the next statement.
- **Cash cap.** Unsettled cash commission is unsecured credit, so once a fleet's exposure reaches the limit its drivers can no longer accept NEW cash jobs (`FLEET_CASH_LIMIT`, 403); wallet and card jobs are unaffected, and cash resumes after the next statement. Exposure = what the fleet's trips since its last live statement net to, when negative (non-cash earnings offset cash commission). The limit is `FLEET_CASH_EXPOSURE_LIMIT` in the fleet's own currency, default **100000**; `0` means no cash jobs. Start there and raise it once a fleet has settled cleanly. A wallet job that falls back to cash at completion is not capped.

## 3. Settlement statements
- Staff create a statement for a period `[start, end)`. It sums COMPLETED trips by completion time: gross = Σ fares, platform fee = Σ fees, cash collected = Σ fares of cash trips, net = gross − fees − cash collected + adjustments.
- One statement per fleet and period. Overlapping periods are refused (application check under a per-fleet lock, plus a database exclusion constraint). Re-sending the same request returns the same statement.
- A statement with no trips is refused. A statement whose net would be negative is refused with `FLEET_OWES_RUNSERV` and the amount owed (section 2b).
- Statuses: PENDING → RECONCILING → APPROVED → PAID. A statement can also be DISPUTED (by the fleet or staff) and returned to RECONCILING, or CANCELLED before payment. PAID is final.

## 4. Paying: evidence is mandatory
Marking a statement PAID requires all of the following, otherwise nothing is written:

1. **Maker-checker.** The admin who approved the statement cannot mark it paid (`FLEET_MAKER_CHECKER=on`, the default; `off` only for a single-admin deployment).
2. **Payment reference** (5–80 characters) from the bank advice. It is unique across all statements, so one transfer cannot settle two statements (`DUPLICATE_PAYMENT_REFERENCE`).
3. **Payment method**: BANK_TRANSFER, MOBILE_MONEY or OTHER.
4. **Amount paid equal to the statement net**, to the kobo (`PAID_AMOUNT_MISMATCH`). Part payments are not recorded as PAID.
5. **Fleet verified** and a **payout account on file** (`FLEET_NOT_VERIFIED`, `PAYOUT_ACCOUNT_MISSING`).
6. Optional: a proof reference (private upload of the bank advice) and a note.

Stored on the statement: reference, method, amount, time paid, who recorded it, and a masked snapshot of the payout account used (e.g. `058 ••••6789`). The audit log records the same fields. A database CHECK (`FleetSettlement_paid_needs_evidence`, added by `m19_fleet_settlement_evidence.sql`) refuses a PAID row without a reference, an amount equal to the net, and a paid time; it is `NOT VALID` so any legacy PAID rows are left alone.

Payout account changes by the fleet are audited with the old and new account masked, so staff can see a recent change before they pay.

## 5. What is not automated
- Runserv does **not** send the money. Staff make the bank transfer outside the system and record the evidence here. There is no bank payout API integration for fleets.
- No automatic matching of statements to bank statement lines; the checker compares the reference to the bank advice by eye.
- Adjustments (credits/penalties) are a single signed amount on the statement; there is no itemised adjustment ledger yet.
- Fleet-trip earnings are not posted to the wallet ledger; the fleet is paid by bank transfer from the statement. If fleets should be paid from wallets, that is a separate piece of work.

## 6. Open decisions for Runserv
- Real commission rates by fleet type and the default settlement term.
- Who may verify fleets and who may approve and pay statements (two different people are required while maker-checker is on).
- Whether disputed amounts are held back from the rest of the statement (today the whole statement is disputed).

## 7. What riders and staff see

- **Riders** see the vehicle the fleet driver is really in. `backend/src/services/fleetVehicleDisplay.js` replaces the make, model, colour and plate from the driver's own profile with the assigned fleet vehicle, and drops the driver's own car photos (they are not photos of the fleet car). It is applied to ride accept, active ride, ride by id, nearby drivers and couriers, delivery accept / active / by id, call lists, guest tracking, company trip lists, and the driver's and courier's own stats screen. For a finished trip it uses the vehicle recorded on the `FleetTrip`, so history does not change when the driver is moved to another vehicle. Nothing is copied onto the driver's profile.
- **Staff** see a `Fleet: <name>` badge (linked to the fleet) on the Users, Drivers and Delivery partners lists and detail pages, with the assigned vehicle on detail pages. The API field is `fleetAffiliation` (null for an independent driver).
- **Fleet portal and staff statements** show the cash line on a statement and a "Cash" marker on cash trips.

## 8. Linking a driver: the fleet code

A fleet owner identifies a driver with a **fleet code**, not by typing an email.

1. The driver (approved, not already on a fleet vehicle) opens the Driver app, goes to **Job eligibility → Join a fleet**, and taps **Get my code**. The code looks like `K7QM-4TXD` (8 characters, no 0/O/1/I/L), is single use, and expires after 48 hours (`FLEET_LINK_CODE_TTL_HOURS`). Getting a new code cancels the old one. Only a keyed hash is stored, so the code is shown once.
2. The driver gives the code to the owner (the app has a Share button).
3. In the fleet portal, **Drivers → Assign driver**, the owner enters the code and taps **Find driver**. The portal shows the driver's **name, photo and last 3 phone digits**, so the owner can confirm it is the right person. It never shows their email, full phone or user id.
4. The owner picks a vehicle and taps **Assign**. The code is used up. If the link is then refused (for example the vehicle is not compliant), the code is given back so the driver does not need a new one.

Why a code and not a permanent id: linking sends the driver's trip earnings to the fleet, so it should only be possible when the driver chooses to hand over the means, and it should stop working. Lookups are rate limited (30 per 15 minutes per user), a wrong, expired or used code gives the same generic "not found" answer, and only fleet roles allowed to assign drivers can look up codes.

Linking by the driver's email still works as a fallback (the old way). It tells the owner whether an email has a Runserv account, so prefer the code.

**Couriers (delivery partners) work the same way.** A courier taps **Join a fleet** in the Courier app; the portal preview says "courier", and the Drivers table tags them **Courier**. The same rules apply: Runserv approval first, the vehicle-type matrix (a bike courier cannot be linked to a car), a compliant vehicle, no assignment mid-delivery. The driving-licence and DriverProfile credential rules are not applied to couriers (they have none on file, and dispatch already treated couriers as outside those rules). Their deliveries are paid to the fleet like ride trips (section 2a) and the rider/receiver sees the assigned fleet vehicle.

API: `POST /api/drivers/fleet-code` (driver), `POST /api/partners/fleet-code` (courier), `POST /api/fleet/drivers/lookup { code }`, and `POST /api/fleet/assignments { vehicleId, driverCode }`.

## 9. Deploying this change

1. Apply, in order, `backend/prisma/migrations/20261205100000_fleet_cash_commission/migration.sql` and `20261205110000_fleet_link_code/migration.sql` (additive, safe to run twice), then `npx prisma migrate resolve --applied <name>` for each and `npx prisma generate`. Deploy the backend after the migrations.
2. Optionally set `FLEET_CASH_EXPOSURE_LIMIT` and `FLEET_LINK_CODE_TTL_HOURS`.
3. The mobile app needs a new build to show **Join a fleet**. Drivers and couriers ship as one build, so one release covers both. The screen is translated into all 10 non-English languages (French, Spanish, Portuguese, German, Danish, Russian, Turkish, Chinese, Hindi, Arabic); have a native speaker review them before launch, especially the sentence saying fleet trips are paid to the fleet and not the driver's wallet. Existing builds keep working: nothing they use has changed, and the new fields on earnings and vehicle screens are additive.
