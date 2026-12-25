// mobile/app.config.js
// Load order matters. dotenv NEVER overwrites a variable that is already set (override is off), so:
//   1. real environment (shell / EAS build profile, e.g. APP_VARIANT in eas.json) always wins,
//   2. then .env.local, 3. then .env.
// Previously both files used `override: true`, which let a developer's .env silently replace the EAS profile's
// APP_VARIANT and build the wrong app (launch-readiness guide §7.1).
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

// Values pasted into a terminal often carry stray quotes or backticks (PowerShell especially). Google then answers
// "OAuth client was not found". Strip them here, and fail an EAS build early if what is left is still not the right shape.
// Also removes ALL whitespace and invisible characters (zero-width space, BOM, NBSP, CR/LF) and smart quotes: keys and client IDs
// never contain any, and they are the usual cause of a value that looks right but fails validation.
const clean = (v) => String(v ?? '')
  .replace(/[\s\u200B-\u200D\u2060\uFEFF\u00A0]+/g, '')
  .replace(/^[`'"\u2018\u2019\u201C\u201D]+|[`'"\u2018\u2019\u201C\u201D]+$/g, '');
// Describe a bad value WITHOUT printing it in full (build logs are not secret): length, ends, and the first illegal character.
const diagnose = (v, allowed) => {
  const bad = [...v].findIndex((c) => !allowed.test(c));
  const ch = bad >= 0 ? [...v][bad] : null;
  return `length ${v.length}, starts "${v.slice(0, 4)}", ends "${v.slice(-4)}"` +
    (ch ? `, first illegal character at position ${bad + 1}: U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}` : ', all characters legal (wrong shape/length)');
};
const ANDROID_KEY = clean(process.env.GOOGLE_MAPS_API_KEY_ANDROID);
const IOS_KEY     = clean(process.env.GOOGLE_MAPS_API_KEY_IOS);
// Google sign-in needs a SEPARATE Android and iOS OAuth client for each store app, because the customer app
// (org.runserv.app) and the driver app (org.runserv.driver) have different package names / bundle IDs and signing keys.
// The web client is shared. The driver app reads GOOGLE_ANDROID_CLIENT_ID_DRIVER / GOOGLE_IOS_CLIENT_ID_DRIVER and never
// falls back to the customer app's IDs (Google would answer "Error 400: invalid_request" for the wrong package).
// The server's GOOGLE_CLIENT_IDS must list every one of these clients.
const IS_DRIVER_BUILD = String(process.env.APP_VARIANT || 'customer').toLowerCase() === 'driver';
const GOOGLE = {
  webClientId:     clean(process.env.GOOGLE_WEB_CLIENT_ID) || undefined,
  iosClientId:     clean(IS_DRIVER_BUILD ? process.env.GOOGLE_IOS_CLIENT_ID_DRIVER     : process.env.GOOGLE_IOS_CLIENT_ID)     || undefined,
  androidClientId: clean(IS_DRIVER_BUILD ? process.env.GOOGLE_ANDROID_CLIENT_ID_DRIVER : process.env.GOOGLE_ANDROID_CLIENT_ID) || undefined,
};
// iOS returns to the app through the "reversed" client ID scheme (com.googleusercontent.apps.<id>), which must be registered.
const IOS_REVERSED_SCHEME = GOOGLE.iosClientId && /^(\d+-[a-z0-9]+)\.apps\.googleusercontent\.com$/.test(GOOGLE.iosClientId)
  ? `com.googleusercontent.apps.${GOOGLE.iosClientId.split('.apps.')[0]}` : null;
const CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const MAPS_KEY_RE  = /^AIza[0-9A-Za-z_-]{35}$/;
const API_URL     = process.env.API_URL ?? 'https://api.runserv.org/api';

// Two store apps from one codebase. APP_VARIANT=customer (default) or driver; set by eas.json profiles or
// `node scripts/with-variant.js <variant> expo start`. The customer variant keeps the existing store identity unchanged.
const VARIANT = String(process.env.APP_VARIANT || 'customer').toLowerCase() === 'driver' ? 'driver' : 'customer';
const fs = require('fs');
const IS_EAS = !!process.env.EAS_BUILD;   // set by EAS Build; local runs may legitimately lack native config files
const V = {
  customer: { name: 'Runserv', slug: 'runserv', scheme: 'runserv', id: 'org.runserv.app',
              projectId: '0e4285b5-e63d-4511-84a2-254e4032880e',
              // Firebase config: prefer EAS "file" environment variables (injected at build time, never committed); fall back to a local file.
              gIos: process.env.GOOGLE_SERVICES_PLIST || './GoogleService-Info.plist', gAndroid: process.env.GOOGLE_SERVICES_JSON || './google-services.json' },
  driver:   { name: 'Runserv Driver', slug: 'runserv-driver', scheme: 'runserv-driver', id: 'org.runserv.driver',
              // The driver app has its OWN Expo project (runserv-driver). EAS_PROJECT_ID_DRIVER can override this default.
              projectId: process.env.EAS_PROJECT_ID_DRIVER || '4bfc210c-82ca-4a0f-bdc3-6a85d0d40d94',
              gIos: process.env.GOOGLE_SERVICES_PLIST_DRIVER || './GoogleService-Info.driver.plist', gAndroid: process.env.GOOGLE_SERVICES_JSON_DRIVER || './google-services.driver.json' },
}[VARIANT];

// Fail an EAS build EARLY and clearly instead of producing a misconfigured binary.
if (IS_EAS) {
  const problems = [];
  if (!V.projectId) problems.push(`EAS project ID for the ${VARIANT} app is not set. Run \`eas init\` with APP_VARIANT=${VARIANT} and set EAS_PROJECT_ID_DRIVER as an EAS environment variable.`);
  for (const [label, f] of [['Android google-services', V.gAndroid], ['iOS GoogleService-Info', V.gIos]]) {
    if (!fs.existsSync(f)) problems.push(`${label} file not found at "${f}". Provide it as an EAS file environment variable (GOOGLE_SERVICES_JSON[_DRIVER] / GOOGLE_SERVICES_PLIST[_DRIVER]) or add the file.`);
  }
  for (const [name, v] of Object.entries(GOOGLE)) if (v && !CLIENT_ID_RE.test(v)) problems.push(`GOOGLE ${name} is not a valid Google client ID (expected 123456789-abc....apps.googleusercontent.com). Got: ${diagnose(v, /[0-9a-z.\-]/)}. Copy it again from Google Cloud and set it without quotes.`);
  for (const [name, v] of [['GOOGLE_MAPS_API_KEY_ANDROID', ANDROID_KEY], ['GOOGLE_MAPS_API_KEY_IOS', IOS_KEY]]) if (v && !MAPS_KEY_RE.test(v)) problems.push(`${name} does not look like a Google Maps key (it should start with AIza and be 39 characters). Got: ${diagnose(v, /[0-9A-Za-z_-]/)}.`);
  if (problems.length) throw new Error('[app.config.js] Build configuration incomplete:\n - ' + problems.join('\n - '));
}

console.log('[app.config.js] variant:', VARIANT, '| API_URL:', API_URL);

module.exports = {
  expo: {
    name:        V.name,
    slug:        V.slug,
    owner:       'dgeemedia',   // Expo account that owns both projects (runserv and runserv-driver)
    // Google sign-in returns to the app through "<package>:/oauthredirect" on Android (expo-auth-session), so the package
    // name MUST be a registered URL scheme. Without it the browser has no app to hand the result to and just lands on a
    // Google search page. iOS uses the reversed client ID scheme.
    scheme:      [V.scheme, V.id, ...(IOS_REVERSED_SCHEME ? [IOS_REVERSED_SCHEME] : [])],
    version:     '1.1.0',
    orientation: 'portrait',
    icon:        './assets/icon.png',
    userInterfaceStyle: 'dark',

    runtimeVersion: { policy: 'appVersion' },
    ...(V.projectId ? { updates: { url: `https://u.expo.dev/${V.projectId}` } } : {}),

    splash: {
      image:      './assets/splash.png',
      resizeMode: 'cover',
      backgroundColor: '#FFFFFF',
    },

    assetBundlePatterns: ['**/*'],

    plugins: [
      [
        'expo-image-picker',
        { photosPermission: 'Allow Runserv to access your photos.', cameraPermission: 'Allow Runserv to use your camera to take profile photos and proof-of-delivery photos.' },
      ],
      [
        'expo-font',
      ],
      // MapLibre v11 native module (rebuild the dev client / EAS build after adding it; Expo Go cannot load it)
      '@maplibre/maplibre-react-native',
      '@react-native-community/datetimepicker',
      '@react-native-firebase/app',
      '@react-native-firebase/messaging',
      ['expo-build-properties', { ios: { useFrameworks: 'static', forceStaticLinking: ['RNFBApp', 'RNFBMessaging'] } }],
      [
        'expo-secure-store',
      ],
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Runserv needs your location to find nearby drivers and show your position on the map.',
          locationAlwaysAndWhenInUsePermission:
            'Runserv uses your location to track your ride in real time.',
          // Active trips keep sharing the car's position when the phone locks (foreground service on Android, background mode on iOS).
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
          isIosBackgroundLocationEnabled: true,
        },
      ],
      './plugins/withRemoveMediaPermissions.js'
    ],

    ios: {
      supportsTablet:   true,
      bundleIdentifier: V.id,
      googleServicesFile: V.gIos,
      entitlements: { 'aps-environment': 'production' },
      infoPlist: {
        NSLocationWhenInUseUsageDescription:
          'Runserv needs your location to find nearby drivers and show your position on the map.',
        NSLocationAlwaysAndWhenInUseUsageDescription:
          'Runserv uses your location to track your ride in real time.',
        ITSAppUsesNonExemptEncryption: false,
      },
      config: {
        googleMapsApiKey: IOS_KEY,
      },
    },

    android: {
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#FFFFFF',
      },
      package:     V.id,
      googleServicesFile: V.gAndroid,
      permissions: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'WAKE_LOCK'],
      config: {
        googleMaps: {
          apiKey: ANDROID_KEY,
        },
      },
    },

    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro',
    },

    extra: {
      apiUrl: API_URL,
      appVariant: VARIANT,
      // Where the "wrong app" screen sends people (https only). Set when the store listings exist.
      otherAppLinks: VARIANT === 'driver'
        ? { ios: process.env.CUSTOMER_APP_IOS_URL, android: process.env.CUSTOMER_APP_ANDROID_URL }
        : { ios: process.env.DRIVER_APP_IOS_URL, android: process.env.DRIVER_APP_ANDROID_URL },
      // Google sign-in (create these in Google Cloud → Credentials → OAuth client IDs)
      google: {
        webClientId:     GOOGLE.webClientId,
        iosClientId:     GOOGLE.iosClientId,
        androidClientId: GOOGLE.androidClientId,
      },
      eas: V.projectId ? { projectId: V.projectId } : {},
    },
  },
};