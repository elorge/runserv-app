'use strict';
// backend/src/utils/actingRole.js
//
// One person, one account. A driver or courier uses the same email, phone and password in the Runserv (customer) app
// as in Runserv Driver, and acts as a customer there.
//
// The mobile apps send  X-App-Variant: customer | driver  (sockets send it as handshake auth `variant`).
// When a DRIVER / DELIVERY_PARTNER account calls from the customer app we NARROW req.user.role to CUSTOMER for that
// request, so every existing customer route, ownership check and "my rides" query behaves exactly as for a rider.
// The stored role is never touched. It stays available as req.user.accountRole, and it is what money rules,
// withdrawals and account-level decisions must use.
//
// It can only ever narrow an earner account to CUSTOMER. It never widens anyone's access (a spoofed header only
// reduces the caller's own permissions), and staff roles (ADMIN, SUPPORT, ...) and CUSTOMER accounts are never affected.

const EARNER_ROLES = ['DRIVER', 'DELIVERY_PARTNER'];

const variantOf = (req) => String(req?.headers?.['x-app-variant'] || '').trim().toLowerCase();

/** The role this request should act as. */
const resolveActingRole = (accountRole, req) =>
  variantOf(req) === 'customer' && EARNER_ROLES.includes(accountRole) ? 'CUSTOMER' : accountRole;

/** The stored role of the signed-in account, whatever the app is acting as. Use for money, audit and account-level rules. */
const accountRoleOf = (req) => req?.user?.accountRole || req?.user?.role;

/** True when an earner account is using the customer app (acting as a customer). */
const isActingAsCustomer = (req) => !!req?.user && req.user.accountRole !== req.user.role && req.user.role === 'CUSTOMER';

module.exports = { EARNER_ROLES, resolveActingRole, accountRoleOf, isActingAsCustomer };
