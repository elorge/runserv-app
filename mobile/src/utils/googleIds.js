// mobile/src/utils/googleIds.js — which Google OAuth client this phone uses (pure, so it can be tested).
// expo-auth-session needs the client for the PLATFORM it runs on; with only a web client on a phone it throws while rendering.
// app.config.js already picks the right Android/iOS client per store app (customer or driver), so here we only decide
// whether Google sign-in can work on this platform at all.
export const googleIdsFor = (google = {}, platform = 'android') => {
  const g = google || {};
  const platformId = platform === 'ios' ? g.iosClientId : platform === 'android' ? g.androidClientId : g.webClientId;
  return {
    ids: { webClientId: g.webClientId, iosClientId: g.iosClientId, androidClientId: g.androidClientId },
    usable: Boolean(platformId),
    missing: platformId ? null : (platform === 'ios' ? 'iosClientId' : platform === 'android' ? 'androidClientId' : 'webClientId'),
  };
};
