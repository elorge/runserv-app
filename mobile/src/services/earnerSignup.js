// mobile/src/services/earnerSignup.js
// "Sign up with Google" in the DRIVER app. Google always creates a rider account first, so the role the person picked on
// the Register screen (Driver or Courier) is remembered here until they have added a phone number and the app has applied
// them for it (POST /users/apply-to-earn). After that the app opens the documents screen once.
import AsyncStorage from '@react-native-async-storage/async-storage';

const ROLE_KEY = '@earner_signup_role';
const DOCS_KEY = '@earner_open_docs';
export const EARNER_ROLES = ['DRIVER', 'DELIVERY_PARTNER'];

const safe = async (fn, fallback = null) => { try { return await fn(); } catch { return fallback; } };

// The saved choice expires, so a leftover from an abandoned sign-up can never apply some later account for a role by surprise.
export const PENDING_TTL_MS = 2 * 60 * 60 * 1000;
export const setPendingEarnRole = (role, now = Date.now()) => safe(() => (EARNER_ROLES.includes(role) ? AsyncStorage.setItem(ROLE_KEY, `${role}|${now}`) : AsyncStorage.removeItem(ROLE_KEY)));
export const parsePendingEarnRole = (raw, now = Date.now()) => {
  const [role, at] = String(raw || '').split('|');
  const age = now - Number(at);
  return EARNER_ROLES.includes(role) && Number.isFinite(age) && age >= 0 && age <= PENDING_TTL_MS ? role : null;
};
export const getPendingEarnRole = async () => parsePendingEarnRole(await safe(() => AsyncStorage.getItem(ROLE_KEY)));
export const clearPendingEarnRole = () => safe(() => AsyncStorage.removeItem(ROLE_KEY));

/** Set once the application has started; the home screen reads it once and opens the documents screen. */
export const markOpenDocuments = (role) => safe(() => AsyncStorage.setItem(DOCS_KEY, EARNER_ROLES.includes(role) ? role : 'DRIVER'));
export const takeOpenDocuments = async () => { const r = await safe(() => AsyncStorage.getItem(DOCS_KEY)); if (r) await safe(() => AsyncStorage.removeItem(DOCS_KEY)); return EARNER_ROLES.includes(r) ? r : null; };
export const clearEarnerSignup = () => safe(() => AsyncStorage.multiRemove([ROLE_KEY, DOCS_KEY]));

/**
 * Which screen does a signed-in person see first? Pure, so the order is testable.
 *   'phone'  → they have no phone number yet (Google sign-up): add and verify one, in either app
 *   'finish' → driver app, a rider who picked Driver/Courier on Register: apply for that role now
 *   'wait'   → driver app, a rider, and we have not yet read what they picked
 *   'wrong'  → the person belongs in the other app (or can apply from the "Want to drive?" screen)
 *   'ok'     → carry on to the normal navigator
 * `roleAllowedHere` is whether their role belongs in this app.
 */
export const gateFor = ({ user, isDriverApp, roleAllowedHere, pendingRole, phoneRequired = true }) => {
  if (!user) return 'ok';
  // phoneRequired comes from the server (false while SMS is off: the code could not be delivered, so the step is skipped).
  // Someone applying to drive or deliver (a rider account in the Driver app) must always give a number, even while SMS is off:
  // the number is saved unverified and verified later, once SMS is on.
  if ((phoneRequired || !roleAllowedHere) && user.role === 'CUSTOMER' && !user.phone) return 'phone';
  if (roleAllowedHere) return 'ok';
  if (isDriverApp && user.role === 'CUSTOMER') {
    if (pendingRole === undefined) return 'wait';
    return pendingRole ? 'finish' : 'wrong';
  }
  return 'wrong';
};
