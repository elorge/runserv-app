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
