# Runserv Pay-Later: what we need from a partner bank (API specification v1)

Give this to a bank's technology team. If the bank already has its own API, we write one small adapter (about a day) that maps it to the four calls below. If it does not, it can implement this specification as is.

**Roles.** The bank is the lender: it decides eligibility, sets the limit, holds the fare and collects repayment from the customer. Runserv never lends and never decides credit.

## 1. Transport and security
- HTTPS only (TLS 1.2+). Bank → Runserv calls are signed; Runserv → bank calls use the bank's own authentication (OAuth2 client credentials, or an API key, plus optional IP allow-listing / mTLS).
- **Idempotency.** Every state-changing call carries `reference` (our idempotency key). Repeating a call with the same `reference` must return the original result and never act twice.
- **Money** is sent as a decimal `amount` with an ISO `currency` (`NGN`). Both sides round to 2 decimals.
- **Timeouts.** We wait 8 seconds. If we time out we assume nothing, and ask the bank to release that `reference`.
- **Personal data (NDPA).** We send a customer's account number, name, phone and email only when the customer enters the account number and agrees on screen. The bank may use them only to decide eligibility and to serve the customer. **Runserv never stores the full account number or writes it to logs:** only the last 4 digits (for display) and the bank's `customerRef`.
- **Proof of ownership is the bank's job.** An account number is not a credential: anyone can type someone else's. The bank must verify that the person applying owns the account, and carries the loss if a wrong person is approved. Our check-digit test only catches typing mistakes. Options, best first: (1) the customer approves on the bank's own page or app; (2) **a one-time code sent by the bank to the phone registered on that account** (section 2); (3) the bank matches account to customer behind the scenes (only if the bank accepts that responsibility in writing).

## 2. Calls Runserv makes to the bank
| Call | Purpose | Request | Response |
|---|---|---|---|
| `POST /verifications` | (OTP banks) Start proving account ownership | `requestRef`, `accountNumber`, `customer {name, phone, email}`, `consentAt` | `status`: `SENT` / `REJECTED`; `verificationRef`, `maskedPhone`. Answer `REJECTED` for "no such account", "not this customer" and "cannot send" alike, so account existence is never revealed. The code expires in 10 minutes. |
| `POST /verifications/{verificationRef}/confirm` | (OTP banks) The customer typed the code | `code`, `requestRef` | `verified`: true/false. When true, also the eligibility fields below (`decision`, `limit`, ...). Wrong code: `verified:false`; we allow 3 tries, then the customer must start again. |
| `POST /eligibility` | (banks without a code step) Is this customer eligible? | `requestRef`, `accountNumber`, `customer {name, phone, email}`, `consentAt`, `offerRef` | `decision`: `ELIGIBLE` / `DECLINED` / `PENDING`; if eligible: `limit`, `available`, `currency`, `customerRef`, `expiresAt`; if declined: `reason` |
| `POST /reservations` | Hold a fare for a trip | `reference`, `customerRef`, `amount`, `currency` | `status`: `RESERVED` / `DECLINED`; `bankRef`, `remaining`, `reason` |
| `POST /reservations/{bankRef}/confirm` | The trip finished; this is the final fare | `reference`, `finalAmount` (never above the hold) | `status`: `CONFIRMED` / `REFUSED`; `remaining` |
| `POST /reservations/{bankRef}/release` | The trip was cancelled; let the hold go | `reference` | `status`: `RELEASED`; `remaining` |

`PENDING` is for banks that review first. Instead of an instant answer, the bank returns `PENDING` and later posts the decision to Runserv (section 3). A `reservation` must be a **guaranteed** commitment: once `RESERVED`, the bank owes Runserv the confirmed amount even if the customer later fails to repay the bank.

Account numbers are 10-digit NUBAN. If the bank gives us its 3-digit CBN code we also test the check digit before sending, to stop typing mistakes reaching the bank. Runserv limits a customer to 5 account checks per hour per bank.

## 3. The response box: what the bank posts to Runserv
`POST https://api.runserv.org/api/bank-webhooks/{bankPartnerId}/pay-later`

Headers: `X-Runserv-Timestamp` (unix seconds) and `X-Runserv-Signature` = hex `HMAC-SHA256(secret, "<timestamp>.<raw request body>")`. The secret is issued per bank in the admin console (shown once, rotatable). Messages older than 5 minutes are rejected. Every message has a unique `eventId` (8 to 100 characters); a repeated `eventId` is acknowledged and applied once. Respond to a retry exactly as to the first call.

| `event` | Body | Effect |
|---|---|---|
| `eligibility.decided` | `requestRef` (the one we sent), `decision` (`ELIGIBLE`/`DECLINED`), `limit`, `available`, `currency`, `customerRef`, `expiresAt`, `reason` | Updates the customer's pay-later status and notifies them. A bank can answer only its own requests. |
| `credit.revoked` | `customerRef` | The customer can no longer book on pay later with this bank. |
| `settlement.paid` | `reference` (the bank's payment reference), `amount`, `tripRefs[]` (the `bankRef` of each trip paid) | Marks those trips paid. It is applied only if every trip is confirmed and the amounts add up exactly; otherwise it is rejected with 422 and nothing changes. |

## 4. Settlement and reconciliation
- **Cycle.** The bank pays Runserv for confirmed trips on an agreed cycle (we recommend daily or weekly, never longer than 7 days). Runserv pauses new trips for a bank that is overdue.
- **Funding.** Ask for a pre-funded float or collateral at least equal to the exposure cap, so the cap is backed by money, not only by a promise.
- **Statement.** A daily file (CSV) of every reservation: `bankRef`, `reference`, status, amount held, amount confirmed, timestamp. Runserv reconciles it against its own records.

## 5. Service levels
Availability 99.5% or better during 05:00 to 24:00 WAT; responses to calls under 3 seconds (95th percentile); a sandbox with test customers for eligible, declined, limit-exceeded and unavailable cases before go-live; a named technical contact and an incident channel.

## 6. What Runserv enforces on its side, whatever the bank does
Per-bank exposure cap (no cap = no trips), per-trip maximum, overdue-settlement pause, a hold that is the fare plus a buffer, one open pay-later trip at a time per customer, and an admin kill switch. See `PAY_LATER.md`.
