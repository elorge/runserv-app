# One account, two apps

One person has one account. The same email/phone and password work in **Runserv** (customer) and **Runserv Driver**.

## Acting role
- Both apps send `X-App-Variant: customer | driver` (sockets: handshake `auth.variant`).
- A DRIVER / DELIVERY_PARTNER calling from the customer app is narrowed to CUSTOMER for that request (`backend/src/utils/actingRole.js`).
  The stored role is untouched and is `req.user.accountRole`. Use `accountRole` for money, withdrawals and account-level rules.
- The mobile app does the same once in `AuthContext` (`userForApp`), so no screen needs to know.
- Narrowing only ever reduces access. Staff and CUSTOMER accounts are never changed.

## Rider to driver (same account)
- `POST /api/users/apply-to-earn { role: DRIVER | DELIVERY_PARTNER }` from either app.
- Needs a phone number and a payout-capable country. Switching driver/courier is allowed until a profile exists.
- It only sets the role. Nobody receives work until the Driver app has collected vehicle + documents and an admin approves.
- Customer app: Profile > "Drive or deliver with Runserv". Driver app: a rider who signs in sees the same panel.

## Safeguards
- A driver cannot accept (or see) a ride/delivery they booked themselves.
- Deleting the account from the customer app is refused for driver accounts (do it from the Driver app).
- Customer-mode sockets use their own slot, so they never kick the driver's live socket or mark the driver offline.

## Notifications
- Someone with both apps installed gets trip messages in the app the trip is about (decided by their relation to the ride/delivery:
  `backend/src/utils/notificationAudience.js`). Account and money messages go to both. Tokens from old builds always qualify,
  and if nothing matches every token is used, so a message is never dropped.

## Wallet and cashback
- One wallet per person. A driver can spend earnings on rides they book as a customer; withdrawals follow the stored (driver) rules.
- Cashback applies to any non-staff user for trips they booked as a customer.
