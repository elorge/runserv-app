# Bills: Flutterwave sandbox checklist (do this before BILLS_ENABLED=true in production)

The unit tests prove OUR logic (charge, refund, idempotency, reconciliation) against a fake provider. They cannot prove
Flutterwave's real paths and field names. All of those live in `src/services/bills/flutterwaveBills.adapter.js` (`PATHS`,
`CATEGORY_CODES`, the status words in `COMPLETED` / `FAILED`). With a Flutterwave TEST key (`FLUTTERWAVE_SECRET_KEY`):

1. `GET /api/bills/catalog` returns your categories (needs `BILLS_ENABLED=true`).
2. `GET /api/bills/catalog/AIRTIME` lists networks. If empty, fix `PATHS.billers` / `CATEGORY_CODES` against the Flutterwave docs.
3. `GET /api/bills/catalog/AIRTIME/<billerId>` lists items. Note `amount: null` means "customer chooses".
4. Electricity / cable: `POST /api/bills/validate` returns `customerName` for a test meter / smartcard.
5. `POST /api/bills/pay` with a fresh `Idempotency-Key` header: wallet debits once, an order row appears, status reaches COMPLETED
   (electricity: a `token`). Repeat the SAME request + key: same order back, no second debit.
6. Force a failure (invalid meter / amount outside the biller's range): the wallet is refunded once, order FAILED, a REFUND row exists.
7. Check what the status endpoint (`PATHS.status`) actually returns for pending / successful / failed bills and make sure
   `status()` maps them (watch the exact `status` words).
8. Fund the Flutterwave balance: bill payments are paid from YOUR Flutterwave balance; when it runs low the provider refuses and
   customers are refunded, so set up a low-balance alert on Flutterwave.

## Switches (env)
| Variable | Default | Meaning |
|---|---|---|
| `BILLS_ENABLED` | off | must be `true` to expose bills (opt-in: it moves real money) |
| `BILLS_CATEGORIES` | AIRTIME,DATA,ELECTRICITY,CABLE_TV | comma list; also INTERNET, EDUCATION |
| `BILLS_MIN_AMOUNT` / `BILLS_MAX_AMOUNT` | 50 / 100000 | limits for any-amount items (airtime, electricity) |
| `BILLS_STALE_NOT_FOUND_MIN` | 60 | minutes before "provider has no record" is treated as failed and refunded |
| `BILLS_SWEEPER_ENABLED` | on | the 2-minute job that settles open orders |
| `BILLS_PROVIDER_TIMEOUT_MS` | 20000 | provider call timeout |
| `BILLS_FEE_<CATEGORY>` | 0 | YOUR service fee per category: `50` (flat), `1%` (percent), `1%:20:200` (percent, min 20, max 200). Categories: AIRTIME, DATA, ELECTRICITY, CABLE_TV, INTERNET, EDUCATION. Takes effect on backend restart; no app update. |

## Where to set fees (no server restart needed)
Admin panel -> Finance -> **Bill payments**: switch services on/off, set the fee per service (flat, percent, min/max) and see earnings.
Saved values override `BILLS_FEE_*` / `BILLS_CATEGORIES`; anything not saved falls back to them. The master **Live / Off switch** is at the top of the same page
and takes effect immediately (customers see "Soon" when it is Off). `BILLS_ENABLED=false` on the server is a hard lock the switch cannot override;
if it was never saved, `BILLS_ENABLED=true` counts as Live. Orders already paid for still settle or refund while the switch is Off. Staff limited to specific countries cannot open this page.

## Your earnings
`GET /api/bills/admin/earnings?since=2026-12-01` (ADMIN / SUPER_ADMIN): completed orders, volume and service fees by category.
Fees count only for completed orders; a failed order is refunded in full, fee included. Flutterwave's own commission is not in this
report (it is settled on your Flutterwave account), so reconcile that from the Flutterwave dashboard.

## Migrations (in order)
1. `20261212090000_bill_orders` 2. `20261212120000_bill_order_fee` (adds the fee column)
Turning bills off in the app needs no release: use the switch in the admin panel (or `BILLS_ENABLED=false` as a hard lock); the catalog 404s and the tiles go back to "Soon".
