# Home-screen ads

Customers see one full-width, auto-swiping ad box on Home (under Rides / Send). Staff manage it in **Admin → Ads**.
The old Couriers tile is gone from Home; "Nearby couriers" is still in the side menu.

## Switch it on
1. Apply the database change. Supabase → SQL editor → paste `backend/prisma/migrations/20261204090000_home_ads/migration.sql` → Run
   (additive, safe to run twice). Then:
   `cd backend && npx prisma migrate resolve --applied 20261204090000_home_ads` and `npx prisma generate`.
2. Deploy backend, admin and the mobile build.
3. Admin → Ads → **New ad**: upload artwork (1200 × 600 px), headline, advertiser, the advertiser's `https://` link. Choose how long it
   runs (1 day … 1 year, or custom dates). Save (it is a draft), then press **Play** to activate.
Until an ad is active the box simply does not appear.

## How it behaves
- Only ACTIVE ads inside their start/end dates, for the customer's country (or "all markets"), are sent to phones. Up to 8, ordered by
  "Order" (higher first). Home reloads them on every visit and on pull-to-refresh.
- The box changes ad every `ADS_ROTATION_SECONDS` (default 5, allowed 3–30). One ad = no swiping. Swiping pauses when Home is not on
  screen, the app is in the background, or the phone has "reduce motion" on.
- A tap is recorded on the server first, then the advertiser's link opens **inside the app (in-app browser)**; if that fails it falls
  back to the phone's browser. Only `utm_source=runserv&utm_medium=app_ad&utm_campaign=ad-xxxxxxxx` is added. No customer details are sent.
- Admin shows impressions (once per customer per ad per hour), clicks (double-taps within 10 s count once), people (once per customer per
  ad per day) and click-through rate, with a 30-day chart.
- Kill switch: `ADS_ENABLED=false` on the backend hides every ad from customers at once (staff can still manage them).
  Pausing a single ad removes it from phones immediately.
- Only Admin / Super Admin can change ads; country-limited staff cannot open the page or the API.

## Notes
- The hourly impression de-duplication is per server instance; with several instances the worst case is N per hour per customer.
- The mobile app needs `expo-web-browser` (already in `mobile/package.json`). It is a native module, so ship the change in a new
  build / EAS update that includes it.
