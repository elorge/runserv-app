# Login PIN, transaction PIN and auto-lock

* Login PIN: 6 digits, optional. Unlocks the app and signs in on a phone the user has used before (same device credential as fingerprint sign-in). Email/ID + password sign-in always still works.
* Transaction PIN: 4 digits. Must differ from the login PIN. Required for wallet transfer, withdrawal and bill payment once `TXN_PIN_REQUIRED=true`. A user without one is walked through creating it at the moment of the first payment.
* PINs are stored only on the server: bcrypt(HMAC-SHA256(PIN_SECRET or JWT_SECRET, userId:pin)). 5 wrong tries lock that PIN for 30 minutes. Reset needs the account password or an emailed code.
* Auto-lock: leaving the app locks it after ~2 s; idle in the app locks after 3 min (PIN or fingerprint needed). Users with neither get signed out (30 s in background, 10 min idle) as before.
* Server: `/api/pin/*`, `/api/auth/pin/login`; migrations `20261224080000_user_pins` and `20261224090000_public_id` (unique Runserv ID, RS-XXXXXXXX).
* Rollout: ship the apps first, then set `TXN_PIN_REQUIRED=true` on Render. Older apps cannot send a PIN and would be blocked.
