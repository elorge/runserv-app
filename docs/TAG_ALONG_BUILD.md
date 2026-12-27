# Tag Along: build status

Full build document: "Tag Along: build document" (Claude Docs). Slices: 0 foundations, 1 host onboarding, 2 routes and trips, 3 browse and book, 4 day of the trip, 5 cancellation and no-show, 6 safety, 7 pilot hardening.

## Slice 0 (done): foundations
* Migration `20261224100000_tag_along`: TagHost, TagVehicle, TagRoute, TagPickupPoint, TagTrip, TagBooking, TagWaitlist, TagRouteInterest, TagReport, TagTripEvent (seat-count check, one live booking per commuter per trip).
* Admin settings: group "Tag Along" in Admin → Countries → Country settings (fee, price per km band, cancellation, alerts, limits). All start safe; `tag_enabled` is off.
* Two switches, both needed: Render env `TAG_ALONG_ENABLED=true` and the per-country setting `tag_enabled`.
* `GET /api/tag/config` (always 200) tells the app whether to show Tag along. Other /api/tag routes answer 404 `TAG_DISABLED` until switched on.
* Mobile: `tagAPI.config` and `useTagAlong()` (no visible change yet).

## Slice 1 (done): host onboarding
* Migration `20261224200000_tag_host_licence_doc` (adds the licence photo column to TagHost).
* Apply: `POST /api/tag/host/apply`, status: `GET /api/tag/host/me`. ID, selfie and licence go to PRIVATE folders (`runserv/tag/ids|selfies|licence`); car photos are public (`runserv/tag/vehicles`).
* Needs a verified phone. A plate can belong to one host. A rejected host can fix and re-apply; approved and suspended cannot.
* Admin: Tag Along hosts (sidebar, features group). Approve, reject with a note (the applicant reads it), suspend, restore. Documents open only through the audited short-lived link (source TAG_HOST).
* Mobile: Tag along tile on Home (only when switched on), Tag along home, Become a host form.

## Slice 2 (done): routes and trips
* No new migration (tables exist in `20261224100000_tag_along`). Note: the enums in `schema.prisma` must be one value per line (Prisma refuses the one-line form).
* Host (approved, licence valid, has a car): `GET /api/tag/host/price-band`, `GET/POST /api/tag/host/routes`, `PATCH /api/tag/host/routes/:id`, `POST .../pause|resume|close`. Up to 4 open routes.
* Price must sit inside the band: highest = distance x `tag_max_price_per_km`, lowest = larger of `tag_min_seat_price` and distance x `tag_min_price_per_km`; staff can override cap, floor and service fee per route.
* New routes wait for review (or go live at once for a host with `tag_auto_approve_after_trips` completed trips; 0 = always review). Declined routes carry your note; the host edits and re-sends.
* Trip generator (`tagGenerator.job.js`): every 6 h and 90 s after start, only if `TAG_ALONG_ENABLED=true`; turn off alone with `TAG_GENERATOR_ENABLED=false`. Creates dated trips for the next `tag_booking_window_days` days (max 60). Editing, pausing or changing a route's fee rebuilds only trips nobody has booked.
* Admin: Tag Along routes (sidebar): tabs by status, approve, decline with note, pause, resume, close, price and fee per route.
* Mobile: My routes (status, reviewer note, edit, pause, resume, close) and Add/Edit route (map pickers, day chips, times, seats, price with allowed range and what the rider pays, up to 5 pickup points). Start and end cannot change after creation.

## Slice 3 (done): browse and book
* No new migration. Two new admin settings (Tag Along group): `tag_booking_cutoff_minutes` (15) and `tag_search_radius_km` (8).
* Rider API (all behind the Tag Along switches): `GET /api/tag/trips` (originLat/Lng, destLat/Lng, date), `GET /api/tag/trips/:id`, `POST /api/tag/trips/:id/book` (needs the transaction PIN when required), `POST|DELETE /api/tag/trips/:id/waitlist`, `GET /api/tag/bookings?scope=upcoming|past`, `GET /api/tag/bookings/:id`.
* Money: booking debits the rider's wallet (seat price + service fee) and the ledger credits account `TAG_ESCROW:<tripId>`. Seat claim, booking and payment are ONE database transaction; a short wallet or a lost race leaves nothing behind. Release to the host (slice 4) and refunds (slice 5) are not built yet, so money stays held.
* Rules: verified phone required; one live seat per rider per trip; cannot book your own trip; booking closes `tag_booking_cutoff_minutes` before departure; 20 booking attempts per 10 minutes per person.
* Return trips leave the route's destination and have a single pickup (where the host starts). The car's plate is hidden until the seat is booked.
* Boarding code: 4 digits derived from the booking (the rider can see it again); only a hash is stored. Checked in slice 4.
* Admin: Tag Along trips (trips list with seats filled, bookings list with search and the total held).
* Mobile: Find a ride (from, to, day), trip detail with pickup choice and price breakdown, book or join the waitlist, My bookings with boarding code and plate.
* Not yet: cancelling a booking (slice 5), telling waitlisted riders when a seat opens (slice 5), trip day (slice 4).

## Slice 4 (done): the day of the trip
* Migration `20261225100000_tag_day_of_trip`: trip last-location columns, per-booking alert/arrival columns, table `TagTripLocation`.
* New admin settings (Tag Along group): `tag_start_early_minutes` (60), `tag_fallback_speed_kmh` (30), `tag_stop_minutes` (2), `tag_eta_traffic_factor` (1.3). Existing ones now in use: `tag_alert_first_minutes`, `tag_alert_second_minutes`, `tag_pickup_grace_minutes`, `tag_payout_delay_minutes`, `tag_max_host_weekly_payout`, `tag_location_retention_days`.
* Flow: host starts the trip (from `tag_start_early_minutes` before departure, up to 3 h after) -> phone sends its location (every ~8 s, foreground) -> riders are alerted by distance -> host taps "I have arrived" at each pickup -> types each rider's 4-digit code (5 wrong tries lock that booking) -> no-show only after arrival + grace -> End trip (every rider must be on board or no-show) -> host is paid after `tag_payout_delay_minutes`.
* **Alerts follow the road distance to each rider's own pickup**, not the clock. The host's position is turned into minutes to that pickup (road routing x traffic factor; straight-line estimate at the fallback speed when routing fails or the car is far), plus `tag_stop_minutes` for each earlier pickup still waiting. First alert at <= 30 min, second at <= 20 min (both editable). If the car is already inside 20 min when first seen, only the second is sent. Each alert is claimed with a conditional update so it can never be sent twice.
* Payout: per rider, one database transaction: host wallet is credited the seat price (minus host commission), Runserv revenue account `PLATFORM:TAG_REVENUE` gets the service fee (+ commission), all debited from `TAG_ESCROW:<tripId>`; a wallet-history row is written for the host. Paid once only. A weekly payout cap (`tag_max_host_weekly_payout`, 0 = off) holds a trip for staff and raises an ops alert.
* Jobs: `tagTripJobs.job.js` every minute pays due trips and daily deletes location points older than the retention days. Stop it alone with `TAG_TRIP_JOBS_ENABLED=false`.
* Rider: Follow your driver (map, minutes to your pickup, boarding code). Host: Today's trips, run screen. Admin: Tag Along trips has a Live now tab with how fresh each car's location is.
* Not yet: refund/settlement for no-shows and cancellations (slice 5, money stays held), ratings (slice 6), SOS (slice 6), tracking while the phone is locked or the app is in the background (needs a native build change; see the remaining tasks list).

## Slice 4b (done): active-trip mode, self-tuning arrival times, missed rides

**Active-trip mode (every kind of trip, not only Tag Along).** `services/activeTrip.js` is a small registry; screens register with `useActiveTrip(owner, active, { bg })`. Registered today: customer ride (from `RideContext`), customer delivery tracking, driver ride, courier delivery, Tag Along host run screen, Tag Along rider "follow your driver". While anything is registered:
* `ActiveTripManager` keeps the screen awake (`expo-keep-awake`), so the phone does not auto-lock.
* Trips that ask for it (driver, courier, Tag host) also run `services/backgroundTrip.js`: an `expo-task-manager` location task with an Android foreground service (notification) and the iOS location background mode. Fixes go to the same place as in the foreground (Tag hosts: REST `POST /api/tag/host/trips/:id/location`; drivers/couriers: the socket). While the app is open the task stays quiet so nothing is sent twice.
* The 3-minute idle lock and the background sign-out are switched off. If the phone is locked by hand anyway, the app still locks, but `AppNavigator` draws the unlock pad (PIN, fingerprint or face) as an overlay over the trip screen instead of replacing the app, so the trip screen, tracking and sockets keep running. Drivers and couriers now lock too (lock only, never sign out) when a PIN or biometric is on.
* Needs a new native build. Android adds `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`; Google Play needs a background-location declaration and a short demo video.

**Arrival times learn.** Each route keeps `etaFactor` and `etaSamples`. When a road-routed alert is sent, the predicted minutes are stored on the booking. When the host taps "I have arrived", predicted vs real minutes update the route's factor (moving average, 25% weight, kept between 1 and 3.5, samples under 8 predicted minutes or over 120 real minutes ignored) and an `ETA_SAMPLE` event is written. Routes without samples use the country setting. Admin Routes page shows the learned value and has "Reset learned timing". New Lagos defaults: traffic factor 1.5, stop minutes 3, fallback speed 25 km/h.

**Arrival check.** "I have arrived" and "No-show" need a host location under 3 minutes old within `tag_arrive_radius_m` (400 m, 0 = off) of the pickup, so a host cannot mark a no-show from home.

**Missed rides are settled** by the payout job after the payout delay, in one transaction per booking: rider pays `tag_noshow_fee_percent` of the seat price (default 100%); host gets `tag_late_cancel_host_share_percent` of that fee (70%), Runserv the rest; the remainder (at least the whole service fee) is refunded to the rider's wallet from the trip escrow, with a wallet-history REFUND row and a notification. `refundFromEscrow` is reusable for slice 5 cancellations. Migration: `20261226100000_tag_eta_learning`.

## Slice 5 (done): cancellations, refunds, waitlist

All in `services/tagAlong/tagCancel.service.js`; every refund comes out of `TAG_ESCROW:<tripId>` with balanced ledger entries and a wallet-history REFUND row, and each booking is claimed with a conditional update first, so nothing is refunded twice.
* **Rider cancels** (`POST /api/tag/bookings/:id/cancel`, quote first with `GET .../cancel-quote`): free until `tag_free_cancel_minutes` (30) before departure, full refund. After that `tag_late_cancel_fee_percent` (100%) of the seat price is charged; the host gets `tag_late_cancel_host_share_percent` (70%) at once, Runserv the rest, the remainder (at least the service fee) goes back. Not possible once the trip has started (the host marks a no-show instead). The seat re-opens (a FULL trip becomes SCHEDULED).
* **Host cancels** (`POST /api/tag/host/trips/:id/cancel`): trip CANCELLED, every held rider refunded in full and told, waitlist told. A cancellation of a trip that had riders is a strike; `tag_host_cancel_strike_limit` (3) strikes in 30 days suspends the host automatically (ops alert). A trip with no riders costs nothing. A started trip cannot be cancelled.
* **Safety net:** the minute job (`tagTripJobs`) finishes refunding any cancelled trip that still has held riders, and runs the waitlist sweep.
* **Waitlist:** when a seat opens, the oldest waiting riders (as many as there are free seats not already offered) get a notification; each has `tag_waitlist_offer_minutes` (15) before the next in line is told. First to book gets the seat.
* **Staff (admin Tag Along trips page):** "Cancel trip" (reason required, strike optional) and "Refund" per booking. A held booking is cancelled with a full refund. An already settled booking (completed, no-show, late cancel) can get one goodwill refund per booking, paid from `PLATFORM:TAG_REVENUE`, capped at what the rider was charged. Everything is written to the audit log.
* No migration in this slice.
* Not done: pausing or closing a route does not cancel trips that already have riders (staff cancel those by hand); ratings and SOS are slice 6.

## Slice 6 (done): safety and trust

All in `services/tagAlong/tagSafety.service.js`. No migration (uses the existing `TagReport` table and the rating columns).
* **Share my trip:** `POST /api/tag/bookings/:id/share` returns a link `/api/tag/share/<token>/page`. The token is the booking id plus an HMAC (`TAG_SHARE_SECRET`, falling back to existing secrets). The page needs no sign-in, shows rider first name, driver first name, car colour/make/plate, route, state and (while the trip runs) the car on a map, refreshing every 15 s. No phone numbers, no boarding code. It stops working 2 hours after the trip ends. All text is filled by the browser from JSON, and the page has its own strict CSP.
* **SOS** (`POST /api/tag/trips/:id/sos`, rider on the trip or its host): the app first offers "Call 112" (setting `tag_emergency_number`) or "Alert Runserv only". The server saves a `TagReport` of kind SOS with the phone's position and the car's last position, writes a trip event and raises a CRITICAL ops alert (in-app to staff plus the webhook if set) with names, phones and the plate. A second tap returns the same report. If alert delivery fails, the report is still saved and shows at the top of the admin Reports page.
* **Reports** (`POST /api/tag/trips/:id/report`): kinds unsafe driving, behaviour, car did not match, payment, driver did not come, other. Max 5 per person per day.
* **Ratings** (`POST /api/tag/bookings/:id/rate`, 1 to 5): only on COMPLETED bookings, once each way, within `tag_rating_window_days` (7). A rider rates the host (running average on the host); the host rates the rider (stored on the booking). A host whose average falls below `tag_min_host_rating` (3.5) after at least `tag_rating_min_count` (5) ratings is paused (status SUSPENDED), told, and an ops alert is raised; staff can reinstate on the hosts page.
* **Admin:** new page Tag Along reports (open SOS always on top, links to the phone and car locations, close with a note, optionally suspend the host).
* **Mobile:** SOS + Share my trip on the rider's follow-your-driver screen and on My bookings while a trip runs; SOS and Report on the host's run screen; star ratings after a completed trip (rider rates the driver, host rates each rider); "Report a problem" after a trip.

## Slice 7 (done): pilot hardening

No migration. See also `docs/TAG_ALONG_PILOT_RUNBOOK.md` (go/no-go list, dry-run script, daily checks, emergency stops).
* `services/tagAlong/tagWatch.service.js` and the minute job (`tagTripJobs`):
  * **Trips nobody started:** a scheduled trip 4 hours past departure (hosts can start up to 3 hours after) is cancelled by the system, every rider refunded, the host gets a strike (suspension at the strike limit).
  * **Stuck-trip watcher** (every 10 minutes): a running trip more than 8 hours after departure, a running trip with riders and no car location for 30 minutes, and a host payout more than a day overdue each raise one ops alert (critical, or warning for payouts).
  * **Escrow check** (every day, and "Run now" in admin): for each trip the ledger balance of `TAG_ESCROW:<tripId>` must equal the total of bookings still held (held, boarded, and completed or no-show not yet paid out). Any difference raises a critical alert and is listed.
  * **Force close** (admin): a stuck running trip is closed by staff; riders still waiting are refunded, riders on board count as ridden and the host is paid for them; with nobody on board the trip is cancelled.
* **Admin Tag Along finance and health page:** money held now, Runserv revenue and goodwill refunds, host payouts, bookings by status for the last 7/30/90 days, host counts, open SOS and reports, the escrow check, and the list of trips that need a person with a Close trip button.
* **Safety valves:** setting `tag_bookings_paused` stops new bookings only (nothing else changes for existing riders); one overall rate limit of 900 requests per 10 minutes per person on all Tag Along routes.

## Slice 8: cascade, lost contact, terms

- **Route closed or host suspended with riders booked.** `tagCancel.cancelRouteTrips` / `cancelHostFutureTrips` cancel future trips that have held bookings and refund riders in full. Closing a route always does it (host closing own route with riders = a strike; staff closing = no strike). Pausing leaves booked trips running unless staff tick "Also cancel trips that already have riders" in the admin Pause dialog. Host suspension (staff, report, low rating, strike limit) cancels the host's future booked trips, no strike.
- **Lost contact.** `tagWatch.autoRecover` runs every minute. Quiet for `tag_lost_contact_warn_minutes` (30): host and riders are told once per hour. Quiet for `tag_lost_contact_close_minutes` (90, 0 = never): trip is force-closed, waiting riders refunded, boarded riders completed, host payout delayed 4x.
- **Terms.** `src/content/tagTerms.js` (versioned text), `TagTermsAcceptance` table (migration `20261227100000_tag_terms`), `GET /api/tag/terms?role=`, `POST /api/tag/terms/accept`. Booking needs RIDER acceptance; host application, route creation and starting a trip need HOST acceptance (error `TAG_TERMS_REQUIRED`, the app opens `TagTermsScreen`). Setting `tag_terms_required` (default on). Draft text and lawyer questions: `docs/TAG_ALONG_LEGAL_DRAFT.md`.

## Slice 9: round trips, weekly pass, host earnings (Release 2/3)

- `tagBooking.service` is split into `prepareLeg` (validate and price, no writes), `commitLeg` (inside a transaction) and `afterBooked` (notifications). `book` uses them, so single and bundle bookings share one set of rules.
- `tagBundle.service`: `POST /api/tag/bundles {kind: ROUND_TRIP|WEEKLY_PASS, tripIds, pickups}` books every leg in ONE transaction (all or nothing). `GET /api/tag/trips/:id/bundle-options` previews what the rider could save.
- The saving comes only out of the Runserv service fee (capped at the fee), so the host always receives the full seat price. Cancelling one leg later follows the normal cancellation rules; the saving is not clawed back.
- Settings: `tag_bundles_enabled`, `tag_round_trip_discount_percent` (10), `tag_weekly_pass_discount_percent` (12), `tag_weekly_pass_min_trips` (3). A round trip is the outward and return trip on the same day; a weekly pass is 3 to 10 trips on one route inside 7 days. Bookings carry `bundleId` (`RT-` or `WP-`).
- `tagEarnings.service`: `GET /api/tag/host/earnings?days=` gives paid, waiting for payout, booked-not-driven, 8 weekly totals and recent trips. Mobile: `HostEarningsScreen`, linked from the Tag along home.
- No new migration: `bundleId` already existed on `TagBooking`.
- Tests: `tagBundle.test.js`, `tagEarnings.test.js`.

## Slice 10: Notify me, route share pages, referral credit (Release 2)

Migration `20261228100000_tag_alerts_referrals` (idempotent): `TagRouteAlert`, `TagRouteAlertHit`, `TagReferral`.

- **Notify me** (`tagAlert.service`): `GET/POST /api/tag/alerts`, `DELETE /api/tag/alerts/:id`. Up to 5 per rider; near-duplicates are merged. When a route goes live (staff approval or trusted-host auto-approval) every alert whose start AND end are within `tag_alert_radius_km` (5) is notified once (`TagRouteAlertHit` unique on alert+route). Notification failures never block approval. Setting `tag_alerts_enabled`.
- **Route share page**: public `GET /api/tag/share/route/:id` (HTML with Open Graph and Twitter tags; only ACTIVE routes; shows places, days, times, seat price; no driver name, plate or phone). `GET /api/tag/routes/:id/link` gives the app the URL and a ready message. Share buttons: host's route list and the rider's trip screen. The preview image is `website/assets/tag-along-share.png` (upload it with the website). Env `PUBLIC_SITE_URL` (default https://runserv.org) sets the Open-in-app link.
- **Referral credit** (`tagReferral.service`): the code is the person's Runserv ID. `GET/POST /api/tag/referral`. Rules: phone verified, not your own code, one code per person, only before the first Tag trip, no swapping codes with the person who invited you. After the new rider's first booking is PAID OUT (`releaseTrip`), both get the credit in the wallet, counter account `PLATFORM:TAG_MARKETING`, paid once (the PENDING row is claimed in the same transaction). Settings: `tag_referral_enabled` (default OFF), `tag_referral_credit_amount` (500), `tag_referral_monthly_cap` (10 per referrer per 30 days). Watch the `PLATFORM:TAG_MARKETING` ledger account: it is Runserv's cost.
- Mobile: "Notify me" on an empty search, "My route alerts" and "Invite a friend" cards on the Tag along home (`TagGrowthCards`).
- Tests: `tagGrowth.test.js`.

## Slice 11: women-only trips (Release 3)

Migration `20261229100000_tag_women_only` (idempotent): `User.womenStatus/womenSelfieUrl/womenVerifiedAt/womenReviewNote/womenReviewedBy`, `TagRoute.womenOnly`.

- **Proof, not a tick-box.** A woman takes a selfie in the app (front camera, stored privately in `runserv/tag/selfies`, never shown to riders or drivers). Staff open it from admin > Tag Along women (audited private-document access, source `TAG_WOMEN`) and approve or decline with a reason. Only `VERIFIED` women can see, book or offer women-only routes. Declined women can send a new selfie. Men have no gender field: nothing is collected from them.
- A selfie review can only show what a face shows. It is a deterrent plus a removable badge, not proof of identity. Staff can remove the badge at any time (for example after a report); that closes her women-only routes (booked riders refunded) and refunds her booked women-only seats.
- Rules in code: `prepareLeg` blocks booking with `TAG_WOMEN_ONLY` (so bundles are covered too); search hides women-only trips from unverified users; trip detail is 403 for them; a host can create a women-only route only when verified; women-only routes are never shown on the public share page; route alerts for them go only to verified women. The setting `tag_women_only_enabled` is OFF by default: turn it on only when someone reviews the queue daily.
- Endpoints: `GET /api/tag/women`, `POST /api/tag/women/verify {selfieUrl}`; staff `GET /api/admin/tag/women?status=`, `POST /api/admin/tag/women/:userId/(approve|reject|revoke)`.
- Mobile: `WomenVerifyScreen`, card on the Tag along home, "Women riders only" checkbox on a new route (verified hosts), WOMEN ONLY badge on search and trip screens.
- Tests: `tagWomen.test.js`.

## Slice 12: stops along the route, ID for women-only (Release 3)

Migrations: `20261229110000_tag_women_id` (`User.womenIdUrl`) and `20261230100000_tag_stops` (`TagStop`, `TagBooking.stopId`). Both idempotent.

- **Women-only now needs a photo ID too.** A woman sends a selfie AND a photo ID showing her face (folder `runserv/tag/ids`). Staff open both from admin > Tag Along women (source `TAG_WOMEN`, fields `womenSelfieUrl` and `womenIdUrl`) and approve only if the ID shows a woman and the face matches. Error `TAG_WOMEN_ID` if the ID is missing. Women who sent only a selfie before this change are still PENDING and will need to resend.
- **Drop-off stops.** A host adds up to 3 stops between the start and the end (not within 1 km of either end, in order along the route). Each stop costs 30% to 95% of the full seat price, rising along the route. The rider picks where to get off when booking; seat price = round(full price x fraction), the Runserv fee is worked out on that part price, and the host is paid that part price. The seat is held for the whole trip. Stops are on outward trips only (return trips have none). Search matches a rider whose destination is near a stop and shows the part price (`matchStopId`). Booking takes `stopId`; unknown stop gives `TAG_BAD_STOP`.
- Stops cannot be changed while riders hold a booking on a stop (`TAG_STOPS_BOOKED`). Late-cancel and no-show fees follow the part price. Round trips and weekly passes always use the full price to the destination.
- The host's trip screen shows where each rider gets off.
- Tests: `tagStops.test.js`, `tagWomen.test.js` (ID rule).

## Slice 13: company accounts, fleet drivers, new countries (Release 3)

Migration `20261231100000_tag_company_pay` (idempotent): `TagBooking.companyId`, `TagBooking.corporateTripId`.

- **Company-paid seats.** A rider who is an ACTIVE member of a company sees the usual "Who pays" choice on the trip screen (`PayerSelector`, `serviceType TAG`). The company's own rules run through `corporate.evaluateBooking` (membership, suspended company, overdue invoice, weekend policy, business hours, purpose, per-trip cap, personal allowance, department budget, manager approval). Tag seats are paid from the company's Runserv WALLET only: PREPAID or HYBRID with enough wallet, never on credit (`TAG_COMPANY_FUNDS`). Money moves company wallet (`COMPANY_WALLET:<id>`) to the trip escrow with a balanced ledger entry; a `CorporateTrip` (serviceType `TAG`, commission 0) is created so the seat counts toward allowances and appears in the company's trip list; an `OrgWalletTx` TRIP_CHARGE is written. Refunds (cancel, no-show remainder, trip cancelled) go back to the COMPANY wallet (`tagCompany.refund`, safe to repeat) and reduce or cancel the company trip. The trip is marked completed when the seat is paid out. Round trips and weekly passes are paid by the rider's own wallet only.
- Not done on purpose: credit/invoice billing for Tag seats (needs invoice-line support) and the manager-approval request screen inside Tag along (the error message tells the rider to pay herself or ask the manager).
- **Fleet drivers.** A driver with an ACTIVE assignment to an ACTIVE fleet is paid through the fleet, as with fleet rides: host payouts, no-show shares and late-cancel shares are credited to the FLEET OWNER's wallet (`payoutUserFor`) and the fleet settles with its driver. The payout notification goes to the fleet owner. Tag trips are not yet listed inside the fleet portal's trip screens or its commission settlement; the credits show in the owner's wallet history. Say so to fleets before onboarding them.
- **More countries.** Terms are per country: `content/tagTerms.js` keeps the Nigerian text and an empty `COUNTRY` map. A country without its own text cannot have Tag along on at all (`tagFlags.isEnabled` checks `hasTerms`). `LEGAL_REVIEWED` lists countries whose text a local lawyer approved. Admin > Tag Along countries (`GET /api/admin/tag/readiness/:country`) shows a checklist: terms, currency, reviewed prices, UTC offset, emergency number, staff SOS line, routing, the two switches, and the manual items only you can confirm.
- Adding a country: (1) add its currency and country row as for rides; (2) in Settings choose the country and set UTC offset, `tag_emergency_number`, `tag_sos_phone`, the seat price limits; (3) have a local lawyer write the terms, add them under `COUNTRY.<CC>` and list the code in `LEGAL_REVIEWED`; (4) check the readiness page until nothing is red; (5) do a five-person dry run; (6) switch `tag_enabled` on for that country last.
- Tests: `tagCompany.test.js`, `tagCountry.test.js`.
