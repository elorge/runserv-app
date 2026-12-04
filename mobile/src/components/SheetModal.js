// mobile/src/components/SheetModal.js
//
// Bottom sheet that stays correctly placed on every phone.
//
// Why the old sheets broke: they were a <Modal> with `height: windowHeight * 0.82` and
// no bottom inset. A Modal is its own window, so (a) the percentage height is measured
// against a number that differs between devices / nav-bar modes and (b) the footer
// ended up underneath Android's navigation bar.
//
// What this does instead (same idea as RequestRide / RequestDelivery):
//   • the sheet is edge-anchored — `top` is derived from the real safe-area top inset,
//     `bottom: 0` — so it fills whatever space the device really has, no magic heights
//   • the Modal gets its own <SafeAreaProvider> (react-native-safe-area-context requires
//     this for Modals) and `navigationBarTranslucent`, so insets are real inside it
//   • footers read `bottomPad` (inset + Android slack) from the render-prop / hook
//
// Usage:
//   <SheetModal visible={open} onClose={() => setOpen(false)} theme={theme}>
//     {({ bottomPad, close }) => ( ... )}
//   </SheetModal>

import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  Animated, Modal, PanResponder, Platform, StyleSheet, TouchableWithoutFeedback,
  View, useWindowDimensions,
} from 'react-native';
import {
  SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { sheetFooterPad } from '../utils/layoutInsets';

const SheetCtx = createContext({ bottomPad: 24, topInset: 0, close: () => {} });
/** Safe-area values that are correct *inside* the sheet's Modal window. */
export const useSheetInsets = () => useContext(SheetCtx);

const DISMISS_DISTANCE = 100;

function SheetBody({
  visible, onClose, theme, topOffset, children, outerInsets, grabbable,
}) {
  const innerInsets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();

  // Whichever provider measured the bigger inset wins — one of them can report 0
  // in a Modal window on some Android builds, and a footer that is too high is a
  // much smaller problem than one hidden behind the nav bar.
  const bottom = Math.max(innerInsets.bottom, outerInsets.bottom);
  const top    = Math.max(innerInsets.top,    outerInsets.top);
  const bottomPad = sheetFooterPad({ bottom });

  const slideY    = useRef(new Animated.Value(winH)).current;
  const dragY     = useRef(new Animated.Value(0)).current;
  const backdropA = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);

  const animateIn = useCallback(() => {
    closingRef.current = false;
    dragY.setValue(0);
    Animated.parallel([
      Animated.spring(slideY, { toValue: 0, tension: 70, friction: 12, useNativeDriver: true }),
      Animated.timing(backdropA, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
  }, [slideY, dragY, backdropA]);

  const animateOut = useCallback((after) => {
    Animated.parallel([
      Animated.timing(slideY,    { toValue: winH, duration: 220, useNativeDriver: true }),
      Animated.timing(dragY,     { toValue: 0,    duration: 220, useNativeDriver: true }),
      Animated.timing(backdropA, { toValue: 0,    duration: 200, useNativeDriver: true }),
    ]).start(() => after?.());
  }, [slideY, dragY, backdropA, winH]);

  // `close` = play the exit animation, THEN tell the parent (so it never just blinks away).
  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    animateOut(onClose);
  }, [animateOut, onClose]);

  useEffect(() => {
    if (visible) animateIn();
  }, [visible, animateIn]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!grabbable,
    onMoveShouldSetPanResponder:  (_, g) => !!grabbable && g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove:    (_, g) => dragY.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > DISMISS_DISTANCE || g.vy > 1.2) close();
      else Animated.spring(dragY, { toValue: 0, useNativeDriver: true, tension: 120, friction: 12 }).start();
    },
  }), [grabbable, dragY, close]);

  const ctx = useMemo(() => ({ bottomPad, topInset: top, close }), [bottomPad, top, close]);

  return (
    <SheetCtx.Provider value={ctx}>
      <View style={StyleSheet.absoluteFill}>
        <TouchableWithoutFeedback onPress={close}>
          <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdropA }]} />
        </TouchableWithoutFeedback>

        <Animated.View
          style={[
            s.sheet,
            {
              top: top + topOffset,
              backgroundColor: theme.background,
              borderColor: theme.border,
              transform: [{ translateY: Animated.add(slideY, dragY) }],
            },
          ]}
        >
          {/* grab handle — drag down to dismiss */}
          <View {...pan.panHandlers} style={s.handleHit}>
            <View style={[s.handle, { backgroundColor: theme.hint + '55' }]} />
          </View>

          {typeof children === 'function' ? children(ctx) : children}
        </Animated.View>
      </View>
    </SheetCtx.Provider>
  );
}

export default function SheetModal({
  visible, onClose, theme, children, topOffset = 20, grabbable = true,
}) {
  const outerInsets = useSafeAreaInsets();
  // Keep the Modal mounted until the parent says we're done, so the exit animation can play.
  const [mounted, setMounted] = useState(visible);
  useEffect(() => { if (visible) setMounted(true); }, [visible]);
  useEffect(() => { if (!visible) setMounted(false); }, [visible]);

  if (!mounted) return null;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <SheetBody
          visible={visible}
          onClose={onClose}
          theme={theme}
          topOffset={topOffset}
          outerInsets={outerInsets}
          grabbable={grabbable}
        >
          {children}
        </SheetBody>
      </SafeAreaProvider>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      android: { elevation: 24 },
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.3, shadowRadius: 16 },
    }),
  },
  handleHit: { alignSelf: 'stretch', alignItems: 'center', paddingTop: 10, paddingBottom: 12 },
  handle:    { width: 40, height: 4, borderRadius: 2 },
});
