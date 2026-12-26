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
