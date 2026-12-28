# Travel and Tours: build record

Plan: `Runserv Travel complete build document.docx`. Seven slices (T1 to T7). This file records what is built.

## T1: foundation (done)

Migration `20270101100000_travel_foundation` (idempotent): `TravelPartner`, `TravelPartnerUser`, `TravelEvent`. Money columns are Decimal(12,2); statuses are strings.

- **Switches.** Server env `TRAVEL_ENABLED=true` AND country setting `travel_enabled` (group "Travel and Tours") AND the country has Travel terms (`content/travelTerms.js`). Off means `/api/travel/*` answers 404 `TRAVEL_DISABLED` (except `/config`, which always answers so the app can hide the tile) and `/e/:slug` is 404.
- **Events** (`services/travel/travelEvent.service.js`). Staff create in admin > Travel events. Rules: future start, capacity 1 to 5,000, minimum people needs a go/no-go date, price above zero. International needs destination country and a partner. Defaults come from settings (local 25% deposit, balance 7 days before, 24h grace; international 30%, 30 days). Withdrawal steps: local 14 / 7 days, international 45 / 30 days (lose deposit, then 50% of price, then everything paid). A partner is required to approve when the event is international or a partner is set; otherwise `partnerApproval=NOT_REQUIRED`.
- **Lifecycle.** DRAFT > (submit) > PENDING_APPROVAL > partner approves > PUBLISHED (auto-publish when complete: cover photo, description, future start). Basic events publish on submit. Staff can unpublish (only with no bookings), close sales, mark finished (after the end), cancel (blocked once seats are taken; refunds arrive in T2). Editing an approved field (price, dates, capacity, partner, destination, includes, excludes, itinerary) of an approved event unpublishes it and asks the partner again. With seats taken, price, start, plan and partner are locked and capacity cannot drop below seats taken.
- **Partners** (`travelPartner.service.js`). Staff add a partner and add people by email or phone (they must have a Runserv account). One person belongs to one partner. Roles OWNER, APPROVER, VIEWER (only the first two can decide). A suspended partner's people lose access and the partner cannot be put on new events.
- **Partner portal.** The same admin website: `Login.tsx` checks `/api/partner/travel/me` after company and fleet. Partner users see only "Events to approve" (their own events, never internal notes). Reject needs a reason.
- **Customer API.** `GET /api/travel/config|categories|events?category=&q=|events/:id|terms`, `POST /terms/accept`. The event detail carries the payment plan preview (deposit, balance, due date; none when the due date has already passed) and the withdrawal table in plain words, with amounts.
- **Share page.** `GET /e/:slug` HTML with preview card tags; shows only public fields.
- **Staff API.** `/api/admin/travel/events` (CRUD, `submit|publish|unpublish|close|cancel|complete`), `/partners` (CRUD, users), `POST /image` (event photos to `runserv/travel`).
- **Mobile.** Travel card on Home when enabled, `TravelHomeScreen` (search, categories, cards), `TravelEventScreen` (details, plan, withdrawal rules, share). Bottom bar says "Booking opens soon".
- **Terms.** Draft text, role `TRAVEL` in `TagTermsAcceptance`; acceptance is enforced at booking time in T2.
- **Tests.** `travel.test.js` (29), `travelRoutes.test.js`.
- **Not in T1:** booking, holds, payments, My Trips, reminders, withdrawals, refunds, transfers, settlements (T2 onward).

## T2: booking and payment plan (done)

Migration `20270102100000_travel_bookings` (idempotent): `TravelBooking`, `TravelPayment`, `TravelRefund`, `TravelBookingEvent`, `TravelTransfer`, `TravelReminderLog`; `TravelEvent.resaleEvaluatedAt/cancelReason`. A partial unique index allows one live booking (HELD, RESERVED or PAID) per person per event; check constraints keep paid amounts between 0 and the total.

- **Seats.** `seatsTaken` changes only by a conditional update (`seatsTaken <= capacity - qty`), so the last seat cannot be sold twice. Holds count as taken and last `travel_hold_minutes` (10). A hold that ran out is released by the sweep, or at once when the same person books again.
- **Plan** (`travelPlan.js`, pure). Normal: 25% deposit of the ticket price, balance due at the end of the day 7 days before (local time), 24h grace. Local events under 14 days away: 50% deposit, due 3 days before. Under 7 days away, or plan off, or the due date too close: pay in full. International: event settings (30% / 30 days) and no short-notice rule. Extras are per person and are paid with the balance. Settings in group "Travel and Tours". Everything is frozen into `planSnapshot` when the seats are held.
- **Paying.** Wallet only. `POST /bookings/:id/pay {amount, idempotencyKey, txnPin}`. First payment at least the deposit (whole price when no plan); later at least `travel_min_part_payment` (2,000) or the balance. The same key never charges twice (unique payment reference). The booking is claimed with a compare-and-set on status and paid total before money moves; a wallet that is short rolls everything back. Money goes wallet to `TRAVEL_ESCROW:<eventId>` as balanced ledger entries.
- **Withdrawing.** `GET cancel-quote` shows exact amounts; `POST cancel {expectedRefund, expectedForfeit}` is rejected (`TRAVEL_QUOTE_CHANGED`) if they moved. Steps frozen in the booking (local 14 / 7 days; international 45 / 30): lose the deposit, then 50% of the ticket price, then everything paid; never more than paid. Forfeited money stays in the event account.
- **Lapse.** Balance still owing after the grace period: status LAPSED, all paid money kept, seats released, eligible for resale refund.
- **Event cancelled or minimum not met.** Staff cancel (or the go/no-go sweep) closes the event first, then refunds every live booking in full and releases holds. A sweep finishes anything missed. Events with bookings can only be taken down by cancelling.
- **Resale refund.** Decision: evaluated ONCE per event at (start minus the transfer cutoff, 48h), because late withdrawals happen after the balance due date. If the event is full of fully paid seats then, late-withdrawn or lapsed seats are refunded in withdrawal order, minus the handling fee (10%), up to the seats resold afterwards.
- **Transfer.** Free until the transfer cutoff. The person must have a verified account in the same country, have accepted the Travel terms and not already hold a seat. What is paid and owed moves with the seat.
- **Automatic payment.** Optional; 09:00 local on the due day. A short wallet sends one message and the grace period runs as normal.
- **Reminders.** 3 days, 1 day and the morning of the due date, a halfway nudge (when under half is paid) and 1 day before the event. A log table with a unique key stops repeats; reminders for moments before the booking existed are skipped.
- **Jobs** (`travelJobs.job.js`, every minute, needs `TRAVEL_ENABLED=true`; stop alone with `TRAVEL_JOBS_ENABLED=false`): hold expiry, lapse, auto-pay, reminders, go/no-go, refund sweep, resale, finish ended events; daily escrow reconciliation raises a CRITICAL ops alert (`TRAVEL_ESCROW_MISMATCH`).
- **Staff.** Admin > Travel bookings (search, timeline, payments, goodwill refund out of kept money with a reason; above `travel_staff_refund_limit` only a Super Admin; attended / no-show; "Check the money"), attendee CSV per event, event cancel refunds everyone. Partners see "People going" for their own events (no wallet or payment details).
- **Mobile.** Book (seats, names, extras, pickup) > hold with countdown > Pay (deposit, full or any amount, transaction PIN) > My trips and the trip screen (progress, pay more, auto-pay switch, withdraw with exact amounts, transfer, history); Travel terms screen.
- **Tests.** `travelBooking.test.js` (33): plan rules, hold, payments, idempotency, the worked example, lapse, cancel, minimum seats, resale, transfer, auto-pay, reminders, 40 people racing for 7 seats, books balance after sell-out / withdraw / lapse / cancel, reconciliation alert, staff refunds.
- **Not in T2:** settlement to the partner and Runserv revenue (T5), waitlist offers (T3), group booking and company seats (T3/T4), passport details for international trips (T5), card or bank payment (wallet only).

## T3: social (migration `20270103100000_travel_social`)

- **Group invite.** The organiser (someone with a booking) makes one link per event: `POST /api/travel/events/:id/invite`, shared as `/e/<slug>?g=CODE`. A friend books their OWN seat with `inviteCode` on hold (`source=GROUP_LINK`, `inviteId`); everyone pays for themselves. A wrong, full or own code never blocks a normal booking, it just books as `APP`. The organiser sees names and whether each friend has paid in full (no money detail). Default group size 10, up to 30.
- **Bring-a-friend credit.** Setting `travel_friend_credit_amount` (0 = off) and `travel_friend_credit_monthly_cap`. After the event completes, for a friend who came through a link and has no earlier completed trip, BOTH people get the amount in their wallet from `PLATFORM:TRAVEL_MARKETING`. One `TravelCredit` row per booking (unique) is created inside the same transaction as the two credits, so it can only pay once; a catch-up sweep retries events finished in the last 30 days.
- **Notify me.** Up to `travel_max_alerts` (5) alerts per person by type and/or city. A sweep announces each newly published event once (`interestNotifiedAt` claim), only for events published in the last 3 days; the migration marks events already live as announced.
- **Waiting list.** Only when sold out. A sweep offers freed seats first come first served; an open offer counts against the free seats for 2 hours so one seat is never offered to two people. Nothing is reserved: the person still has to book. Booking removes them from the list.
- **Where next.** Staff add ideas (Admin > Travel community); people vote once per idea and can undo.
- **Recap.** Photos: only people with a paid or completed booking, once the event has started, Cloudinary links only, `travel_photos_per_person` (6) each, staff approve before others see them. Ratings: 1 to 5 once, after the trip is completed; the event average and count update.
- **Share.** The share text shows date, city, price and seats left (when 10 or fewer). The public `/e/<slug>` page shows an invite note when opened with `?g=`.
- **Jobs.** Added to the minute job: `credits`, `alerts`, `waitlist`.
- **Tests.** `travelSocial.test.js` (13).
- **Not in T3:** a generated picture card (no image library on the server or in the app; the existing preview card on the link covers WhatsApp and social), opening a friend's link directly in the app (needs app links; the friend types the group code on the booking screen), company-paid seats (T4).

## T4: company seats (migration `20270104100000_travel_company`)

- **Buy.** Company portal > Travel seats (`/api/corporate/travel`), ORG_ADMIN or FINANCE only (`buyTravel`). Company WALLET only, never credit. In one transaction: seats are taken (same guarded update as normal booking), the company wallet is debited, the money goes to `TRAVEL_ESCROW:<eventId>`, and one code `TS-XXXXXXXX` per seat is created. A purchase key makes a repeated tap harmless. Settings: `travel_sponsor_max_seats` (100), `travel_sponsor_release_hours` (72).
- **Claim.** `POST /api/travel/sponsor/claim {code}`. The person must be an active member of that company and have accepted the Travel terms. The code is claimed first (compare and set), then a `PAID` booking is created (`source=SPONSORED`, `companyId`, `sponsorCodeId`, payment kind `SPONSOR`). No seat is taken again, no money moves. Sponsored seats cannot be transferred.
- **Hand back.** Company: unused codes only, until the release cutoff; refund to the company wallet, seat released. Person: hands their seat back before the transfer cutoff; no money moves and the code becomes available again.
- **Event cancelled or minimum not met.** Claimed bookings are refunded to the COMPANY wallet (never the staff member's), unclaimed codes are voided and refunded; a sweep finishes anything missed. Unclaimed paid seats count towards the minimum.
- **Money check.** Escrow must equal paid minus refunded for bookings plus the value of unclaimed codes.
- **Quotes.** `TravelQuoteRequest`: company asks (max 10 open), staff reply with text and optional amount, the company owner is notified. Staff page: Admin > Travel company seats.
- **Receipt.** Printable page per purchase, clearly "not a tax invoice".
- **Tests.** `travelSponsor.test.js` (13).

## Settlement (migration `20270105100000_travel_settlement`)

Missing from T2 and added later. `travelSettlement.service.js`: after an event is COMPLETED (no open bookings, resale check done), staff press Settle (Admin > Travel settlements). Held money per booking = paid minus refunded. Kept bookings (COMPLETED, NO_SHOW) plus company seats nobody used are ticket income; everything else held is forfeited charges. Runserv revenue = partner `marginPercent` of ticket income + the Runserv share (booking snapshot, default 40%) of forfeited charges; with no partner it is all revenue. Ledger: `TRAVEL_ESCROW:<event>` debited, `PLATFORM:TRAVEL_REVENUE` and `TRAVEL_PARTNER_PAYABLE:<partner>` credited, in one transaction guarded by a compare-and-set on `TravelEvent.settledAt` and a unique `TravelSettlement.eventId` plus a database check that revenue + partner = pool. It refuses to run if the event account does not equal the bookings. Marking the transfer paid (reference required) debits the payable against `PLATFORM:CLEARING`. The daily money check subtracts what was settled. Tests: `travelSettlement.test.js` (5).

## T5: transport (migration `20270106100000_travel_transport`)

- Staff set pickup points (name, address, HH:MM) per event; a point people chose cannot be removed. A paid shuttle is an event extra with `transport:true`; choosing it requires a pickup point. Free pickup text still works when an event has no points.
- Shuttles are typed-in records (fleet name, driver, phone, plate, seats), optionally tied to a pickup point. They are not linked to fleet accounts.
- Pickup list by stop with paid state, boarding marks and CSV (formula-safe). Partners can read the list, mark boarding and send updates for their own events.
- Updates (max 10 per hour per event) are pushed to everyone RESERVED or PAID and shown on their trip with the driver details.
- Tests: `travelTransport.test.js` (4).

## T6: website (no migration)

- `website/travel.html`: Travel page. Upcoming trips come from the public `GET /api/public/travel-events` (`routes/travelPublic.routes.js`): PUBLISHED events that have not started, public fields only, 404 when Travel is off, empty list on error, rate limited. Each card opens the `/e/<slug>` share page. Waiting list posts to the existing demo-request endpoint with interest `TRAVEL` (also `TAG_ALONG` now allowed). No migration: `interest` is a text column.
- Partners logo strip: "APPROVED PARTNERS LOGO STRIP" on `index.html` and `travel.html`, grey placeholder boxes. Drop logos into `website/assets/partners/` (see README.txt there) and swap a box for an `<img>`.
- Website copy: "New" and "Pilot" removed. Tag along and Travel and tours are ordinary cards in "Why people choose Runserv"; the dark Tag along band is gone. Travel added to nav, footers and sitemap.
- Tests: `travelPublic.test.js` (1).

## T7: international (migration `20270107100000_travel_international`)

- **Passport details.** Per traveller (one per seat) on an international booking that has paid its deposit (RESERVED, PAID or COMPLETED). Name, passport number, nationality, date of birth and expiry are validated (expiry must be at least 6 months after the trip ends) and stored as ONE AES-256-GCM blob in `TravelTraveller.payload`. Key: env `TRAVEL_DATA_KEY` (32 random bytes, base64). Without the key nothing is stored. Customers only ever see the last 3 characters.
- **Documents.** The checklist is the event's existing `travelDocsRequired` list (typed in the event form). Customers upload to the private folder `runserv/travel/docs` (only private references are accepted). Staff or the partner approve or reject (reject needs a note and notifies the customer). Opening a file gives a 2-minute signed link, needs a reason, is logged.
- **Access.** Staff (Admin > Travel international) and the partner (their event, Partner portal) see progress freely. Passport details and file links need a typed reason; each look is written to `TravelDataAccess` and the admin activity log.
- **Deletion.** `deleteAfter` = trip end + `travel_traveller_data_keep_days` (default 30). Job step `travellerData` wipes the encrypted blob, last 3, document references and deletes the private files; it also wipes details of bookings that were cancelled, lapsed or expired.
- **Plan and tier defaults.** International deposit percent and balance days already existed (`travel_international_*`); added `travel_intl_tier1_days` (45), `travel_intl_tier2_days` (30), `travel_intl_tier2_percent` (50). New international events use them (existing events keep their stored tiers).
- **Vacation requests.** Customer "Plan my holiday" (max 3 open); staff reply with text and optional price, the customer is notified; staff can close.
- Public API surface: customer `/api/travel/bookings/:id/travellers`, `/vacation`; staff `/api/admin/travel/events/:id/travellers/{progress,reveal}`, `/travellers/:id/docs/:key/{review,link}`, `/vacations`; partner mirror under `/api/partner/travel`.
- Tests: `travelTraveller.test.js` (8).

## Money fixes: supplier costs and required commission (migration `20270108100000_travel_supplier_costs`)

- Event field `supplierCosts` (staff only, `label | amount` lines in the event form, shown when a partner is chosen). Settlement takes them off ticket income BEFORE the Runserv commission: commission = marginPercent x (ticket income - supplier costs). The partner receives the rest (including the cost money they paid suppliers). With no partner, costs are ignored. Costs above ticket income block settlement. Costs cannot change once an event is settled. Stored on the settlement row too.
- A partner cannot be created without `marginPercent` (error `TRAVEL_MARGIN_REQUIRED`), and it cannot be blanked later. The admin partner form now has the commission percent (required) and Runserv's share of cancellation charges.
- Tests: 2 more settlement tests, 1 event/partner test.

## Front doors (no migration)

- Customer app signed-out front door is now `screens/Auth/GuestHomeScreen.js` (all five features, live trips from `/api/public/travel-events`, resume banner, sticky sign-up bar). "Plan a ride" opens the existing Boarding Pass preview.
- Website home page: new hero with a phone that cycles Rides, Parcels, Tag along, Travel and Company screens, a seven-tile feature grid and a trust strip.

## Support upgrade
- Ticket categories now include Tag along, Travel and tours, Company account and Safety. Migration `20270109100000_support_reference` adds refType/refId/refLabel to SupportTicket.
- "Get help with this booking" on the Travel trip screen and the Tag along bookings list attaches the booking reference; staff see "About: ..." in Admin tickets.
- Safety tickets are forced urgent and raise a critical ops alert ("Call the customer now"). Admin shows a red banner.
- Support screen has "Report a safety problem"; guest home has a "Need help?" email link.
- Help centre text lives in Admin > Settings > Help Center (`help_content`). The new default only appears if the stored value is empty: paste the new sections in yourself.

## Customer web app (webapp/, app.runserv.org)
- Same account as the app (same API). Travel: browse, hold seats, pay from wallet, my trips, get help. Tag along: search rides by place, book from wallet, boarding code, my rides. Wallet top-up, phone verification, help requests (tickets carry the booking reference).
- Phase 2 added: passport details and document upload (private storage, pictures shrunk in the browser), cancel with refund preview (same quote check as the app), seat transfer, transaction PIN setup (needs the account password).
- Not on the web: live tracking, SOS, sharing a trip, women verification, Google-only accounts setting a PIN. These say "use the app".
- Deploy: new Vercel project, Root Directory `webapp`, domain `app.runserv.org` (DNS CNAME to Vercel). `https://app.runserv.org` is already in the backend CORS list. Redeploy the backend once.
