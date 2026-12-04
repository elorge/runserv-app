// mobile/src/config/variant.js
// One codebase, two store apps. APP_VARIANT is chosen at build time (see app.config.js / eas.json):
//   customer → "Runserv"         : riders and senders (role CUSTOMER)
//   driver   → "Runserv Driver"  : drivers and couriers (roles DRIVER, DELIVERY_PARTNER)
// The same backend and accounts serve both. One person has ONE account: a driver or courier signs in to the customer
// app with the same email/phone and password and acts as a customer there (the server narrows them to CUSTOMER for those
// calls, see backend/src/utils/actingRole.js; the app does the same in userForApp below). Their driver/courier role is
// untouched and keeps working in the Driver app. A rider cannot use the Driver app until they have applied as a driver.
// The server still enforces every permission, so this is a product boundary, not a security one.
import Constants from 'expo-constants';

export const VARIANTS = {
  customer: { id: 'customer', appName: 'Runserv',        roles: ['CUSTOMER'],                      otherApp: 'Runserv Driver' },
  driver:   { id: 'driver',   appName: 'Runserv Driver', roles: ['DRIVER', 'DELIVERY_PARTNER'],    otherApp: 'Runserv' },
};

/** Unknown or missing values fall back to the customer app, never to a mixed app. */
export const resolveVariant = (raw) => (String(raw || '').toLowerCase() === 'driver' ? VARIANTS.driver : VARIANTS.customer);

export const roleAllowed = (variant, role) => resolveVariant(variant?.id ?? variant).roles.includes(role);
export const rolesFor = (variant, allRoles) => allRoles.filter((r) => roleAllowed(variant, r.id ?? r));

const EARNER_ROLES = ['DRIVER', 'DELIVERY_PARTNER'];

/**
 * The user as THIS app should see them. In the customer app a driver/courier is a customer everywhere in the UI; their
 * real role is kept as accountRole. Safe to apply twice. The Driver app and everyone else get the user unchanged.
 */
export const userForApp = (variant, user) => {
  if (!user || typeof user !== 'object') return user;
  if (resolveVariant(variant?.id ?? variant).id !== 'customer') return user;
  if (!EARNER_ROLES.includes(user.role)) return user;
  return { ...user, accountRole: user.role, role: 'CUSTOMER' };
};

export const APP_VARIANT = resolveVariant(Constants.expoConfig?.extra?.appVariant);
