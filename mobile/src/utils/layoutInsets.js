// mobile/src/utils/layoutInsets.js
//
// One place for "how much room do I leave at the bottom of the screen".
// Mirrors the custom tab bar maths in navigation/*Navigator.js + AnimatedTabBar.js
// so screens that sit above the tab bar and sheets that cover it both clear the
// phone's navigation bar / home indicator on every device.

import { Platform } from 'react-native';

export const TAB_CONTENT_H = 54;
// Android 3-button / gesture bars report slightly short insets on some OEMs, so the
// tab bar already adds a little slack. Sheets use the same slack.
export const ANDROID_EXTRA_BOTTOM = Platform.OS === 'android' ? 16 : 0;

/** Height of the floating custom tab bar (it is absolutely positioned over screens). */
export const tabBarHeight = (insets) =>
  TAB_CONTENT_H + (insets?.bottom ?? 0) + ANDROID_EXTRA_BOTTOM;

/** Bottom padding for scrollable content that lives BEHIND the tab bar. */
export const contentBottomPad = (insets, extra = 16) => tabBarHeight(insets) + extra;

/** Bottom padding for a footer/CTA that sits at the very bottom of a full-window sheet. */
export const sheetFooterPad = (insets, extra = 12) =>
  Math.max(insets?.bottom ?? 0, 0) + ANDROID_EXTRA_BOTTOM + extra;
