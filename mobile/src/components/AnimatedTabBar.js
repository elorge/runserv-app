// mobile/src/components/AnimatedTabBar.js
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { BottomTabBar } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  useDerivedValue,
} from 'react-native-reanimated';
import { useScrollY } from '../context/ScrollContext';

// The floating bar would cover the buttons at the bottom of these inner screens. Each has its own back arrow.
const FULL_SCREEN = new Set(['TagAlongHome', 'BecomeHost', 'HostRoutes', 'CreateRoute', 'FindRide', 'TagTrip', 'MyTagBookings', 'HostTrips', 'HostTripRun', 'HostEarnings', 'TagTerms', 'WomenVerify', 'TrackDriver',
  'TravelHome', 'TravelEvent', 'TravelBook', 'TravelPay', 'TravelTerms', 'MyTrips', 'TravelTrip', 'TravelIdeas', 'TravelAlerts', 'TravelPhotos', 'TravelTravellers', 'TripPlanner', 'TravelVacation', 'TravelCompanyCode', 'Savings', 'Mail']);

const AnimatedTabBar = (props) => {
  const scrollY  = useScrollY();
  const insets   = useSafeAreaInsets();

  const TAB_CONTENT_H = 54;
  const EXTRA_BOTTOM  = Platform.OS === 'android' ? 16 : 0;
  const TAB_HEIGHT    = TAB_CONTENT_H + insets.bottom + EXTRA_BOTTOM;

  // Track previous scroll position as a shared value (safe inside worklets)
  const lastScrollY  = useSharedValue(0);
  const translateY   = useSharedValue(0);

  // useDerivedValue runs as a worklet and can safely read/write shared values
  useDerivedValue(() => {
    const current = scrollY.value;
    const delta   = current - lastScrollY.value;

    if (Math.abs(delta) > 5) {
      lastScrollY.value = current;
      if (delta > 0 && current > 50) {
        // Scrolling DOWN and past threshold → hide tab bar
        translateY.value = withTiming(TAB_HEIGHT, { duration: 220 });
      } else {
        // Scrolling UP → show tab bar
        translateY.value = withTiming(0, { duration: 220 });
      }
    }
  });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const screen = getFocusedRouteNameFromRoute(props.state.routes[props.state.index]);
  if (FULL_SCREEN.has(screen)) return null;

  return (
    <Animated.View style={[styles.container, animatedStyle]}>
      <BottomTabBar {...props} />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left:     0,
    right:    0,
    bottom:   0,
    zIndex:   100,
  },
});

export default AnimatedTabBar;