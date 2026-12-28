# Runserv customer web app (app.runserv.org)

A small website where customers use the same Runserv account as the mobile app. There is no build step: plain files (`index.html`, `app.js`, `vercel.json`, logos in `assets/`, copied from `website/assets`).

## What it does
- Sign in or create an account (same email or phone and password as the app).
- Travel: browse trips, hold seats, pay from the wallet, passport details and document upload (international trips), cancel with refund preview, transfer a seat.
- Tag along: search rides by place, book from the wallet, see the boarding code.
- Wallet top-up, transaction PIN setup, help requests (tickets carry the booking reference).
- Every booking page tells people to get the app (Google Play or App Store) for live tracking, SOS, trip sharing and notifications.

## Not on the web (app only)
Live tracking, SOS, sharing a trip, women verification, setting a PIN for Google-only accounts.

## Deploy on Vercel
1. Vercel > Add New > Project. Import the repo, or run `vercel` inside this folder.
2. Root Directory: `webapp`. Framework Preset: Other. Leave build command and output directory empty. Deploy.
3. Project > Settings > Domains > add `app.runserv.org`. Add the DNS record Vercel shows (usually CNAME `app` to `cname.vercel-dns.com`). Wait until it shows valid; HTTPS is automatic.
4. Redeploy the backend on Render once. `https://app.runserv.org` is already in the backend CORS list in `backend/src/app.js`. If sign-in fails with a CORS error, this is the cause.
5. Upload the `website/` folder again so the Travel page shows the "Book on the web" button.
6. Test on a phone: sign in, hold seats, add money, pay; one Tag along ride; one international booking with a document upload; one cancellation.

## Google sign-in
The button appears only when `GOOGLE_CLIENT_ID` at the top of the Google section in `app.js` is filled in.
1. Use the same WEB client ID you already use for the app (Google Cloud Console > APIs and Services > Credentials > OAuth client of type Web). Paste it into `GOOGLE_CLIENT_ID` in `app.js`.
2. On that same client, add `https://app.runserv.org` under Authorized JavaScript origins (and `http://localhost` if you test locally). Save and wait a few minutes.
3. Make sure that client ID is in the backend `GOOGLE_CLIENT_IDS` on Render (it must be, if Google sign-in works in the app).
4. Redeploy the web app. The "Continue with Google" button then shows on the sign-in and create-account pages.
Staff and admin accounts cannot use Google sign-in. A Google user with no phone still has to verify a phone before booking Travel.

## Updating
Change the files, then redeploy (push to the repo, or run `vercel --prod` here).

## Settings to know
- API address: `API` at the top of `app.js` (`https://api.runserv.org/api`). If it changes, also change `connect-src` in `vercel.json`, or the browser will block the calls.
- `vercel.json` sets the security rules: the page can only talk to the Runserv API, cannot be put in a frame, and sends no referrer.
- The login token is kept in the browser's local storage. "Sign out" clears it.

## Needed on the server
- Travel and Tag along switched on for the customer's country (`TRAVEL_ENABLED`, `TAG_ALONG_ENABLED`, country settings).
- `TRAVEL_DATA_KEY` set, or passport details are refused.
- Payment provider keys set, for wallet top-up.
- Phone codes (SMS) switched on, or customers cannot verify their phone, which Travel booking requires.

## Not tested
Built and checked against a fake server only. Test with real money, real phones and a real passport upload before telling customers.
