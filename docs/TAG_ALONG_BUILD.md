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
