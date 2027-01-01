// mobile/src/navigation/CustomerNavigator.js
// ── 4-tab navigator with wallet balance badge ─────────────────────────────────
import MailScreen from '../screens/Shared/MailScreen';
import React, { useState, useEffect, useRef } from 'react';
import { Platform, View, Text, StyleSheet, Animated } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator }     from '@react-navigation/stack';
import { Ionicons }   from '@expo/vector-icons';
import { BlurView }   from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme }   from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { ScrollProvider } from '../context/ScrollContext';
import AnimatedTabBar from '../components/AnimatedTabBar';
import { walletAPI }  from '../services/api';

import HomeScreen              from '../screens/Customer/HomeScreen';
import RequestRideScreen       from '../screens/Customer/RequestRideScreen';
import RequestDeliveryScreen   from '../screens/Customer/RequestDeliveryScreen';
import NearbyDriversScreen     from '../screens/Customer/NearbyDriversScreen';
import NearbyPartnersScreen    from '../screens/Customer/NearbyPartnersScreen'; // ← NEW
import RideTrackingScreen      from '../screens/Customer/RideTrackingScreen';
import DeliveryTrackingScreen  from '../screens/Customer/DeliveryTrackingScreen';
import HistoryScreen           from '../screens/Customer/HistoryScreen';
import WalletScreen            from '../screens/Customer/WalletScreen';
import SavingsScreen           from '../screens/Customer/SavingsScreen';
import RateRideScreen          from '../screens/Customer/RateRideScreen';
import RateDeliveryScreen      from '../screens/Customer/RateDeliveryScreen';
import TripChatScreen from '../screens/Shared/TripChatScreen';
import ProfileScreen           from '../screens/Shared/ProfileScreen';
import EditProfileScreen       from '../screens/Shared/EditProfileScreen';
import NotificationsScreen     from '../screens/Shared/NotificationsScreen';
import ChangePasswordScreen    from '../screens/Shared/ChangePasswordScreen';
import SupportScreen           from '../screens/Shared/SupportScreen';
import SubmitTicketScreen      from '../screens/Shared/SubmitTicketScreen';
import MyTicketsScreen         from '../screens/Shared/MyTicketsScreen';
import TicketDetailScreen      from '../screens/Shared/TicketDetailScreen';
import TransferScreen          from '../screens/Shared/TransferScreen';
import WalletTopUpScreen       from '../screens/Shared/WalletTopUpScreen';
import BillPayScreen           from '../screens/Customer/BillPayScreen';
import TagAlongHomeScreen      from '../screens/TagAlong/TagAlongHomeScreen';
import TravelHomeScreen        from '../screens/Travel/TravelHomeScreen';
import TravelEventScreen       from '../screens/Travel/TravelEventScreen';
import TravelBookScreen        from '../screens/Travel/TravelBookScreen';
import TravelPayScreen         from '../screens/Travel/TravelPayScreen';
import TravelTermsScreen       from '../screens/Travel/TravelTermsScreen';
import MyTripsScreen           from '../screens/Travel/MyTripsScreen';
import TravelTripScreen        from '../screens/Travel/TravelTripScreen';
import TravelIdeasScreen       from '../screens/Travel/TravelIdeasScreen';
import TravelAlertsScreen      from '../screens/Travel/TravelAlertsScreen';
import TravelPhotosScreen      from '../screens/Travel/TravelPhotosScreen';
import TravelTravellersScreen from '../screens/Travel/TravelTravellersScreen';
import TripPlannerScreen from '../screens/Travel/TripPlannerScreen';
import TravelVacationScreen   from '../screens/Travel/TravelVacationScreen';
import TravelCompanyCodeScreen from '../screens/Travel/TravelCompanyCodeScreen';
import BecomeHostScreen        from '../screens/TagAlong/BecomeHostScreen';
import HostRoutesScreen        from '../screens/TagAlong/HostRoutesScreen';
import CreateRouteScreen       from '../screens/TagAlong/CreateRouteScreen';
import FindRideScreen          from '../screens/TagAlong/FindRideScreen';
import TagTripScreen           from '../screens/TagAlong/TagTripScreen';
import MyTagBookingsScreen     from '../screens/TagAlong/MyTagBookingsScreen';
import HostTripsScreen         from '../screens/TagAlong/HostTripsScreen';
import HostTripRunScreen       from '../screens/TagAlong/HostTripRunScreen';
import HostEarningsScreen      from '../screens/TagAlong/HostEarningsScreen';
import TagTermsScreen          from '../screens/TagAlong/TagTermsScreen';
import WomenVerifyScreen       from '../screens/TagAlong/WomenVerifyScreen';
import TrackDriverScreen       from '../screens/TagAlong/TrackDriverScreen';
import WithdrawalScreen        from '../screens/Shared/WithdrawalScreen';
import ApplyToEarnScreen       from '../screens/Customer/ApplyToEarnScreen';
import AppFeedbackScreen       from '../screens/Shared/AppFeedbackScreen';
import LegalScreen             from '../screens/Shared/LegalScreen';
import TransactionHistoryScreen from '../screens/Shared/TransactionHistoryScreen';
import DeleteAccountScreen from '../screens/Shared/DeleteAccountScreen';
import MyOrganisationScreen from '../screens/Customer/MyOrganisationScreen';
import OffersScreen        from '../screens/Customer/OffersScreen';
import OfferDetailScreen   from '../screens/Customer/OfferDetailScreen';
import PayLaterOfferScreen from '../screens/Customer/PayLaterOfferScreen';

const Tab   = createBottomTabNavigator();
const Stack = createStackNavigator();

// ── Stack navigators ──────────────────────────────────────────────────────────
// Travel and Tag Along open from both Home and History, so both stacks register them.
const tripScreens = (
  <>
    <Stack.Screen name="TagAlongHome" component={TagAlongHomeScreen} />
    <Stack.Screen name="TravelHome"   component={TravelHomeScreen}   />
    <Stack.Screen name="TravelEvent"  component={TravelEventScreen}  />
    <Stack.Screen name="TravelBook"   component={TravelBookScreen}   />
    <Stack.Screen name="TravelPay"    component={TravelPayScreen}    />
    <Stack.Screen name="TravelTerms"  component={TravelTermsScreen}  />
    <Stack.Screen name="MyTrips"      component={MyTripsScreen}      />
    <Stack.Screen name="TravelTrip"   component={TravelTripScreen}   />
    <Stack.Screen name="TravelIdeas"  component={TravelIdeasScreen}  />
    <Stack.Screen name="TravelAlerts" component={TravelAlertsScreen} />
    <Stack.Screen name="TravelPhotos" component={TravelPhotosScreen} />
    <Stack.Screen name="TravelTravellers" component={TravelTravellersScreen} />
    <Stack.Screen name="TripPlanner" component={TripPlannerScreen} />
    <Stack.Screen name="TravelVacation" component={TravelVacationScreen} />
    <Stack.Screen name="TravelCompanyCode" component={TravelCompanyCodeScreen} />
    <Stack.Screen name="BecomeHost"   component={BecomeHostScreen}   />
    <Stack.Screen name="HostRoutes"   component={HostRoutesScreen}   />
    <Stack.Screen name="CreateRoute"  component={CreateRouteScreen}  />
    <Stack.Screen name="FindRide"     component={FindRideScreen}     />
    <Stack.Screen name="TagTrip"      component={TagTripScreen}      />
    <Stack.Screen name="MyTagBookings" component={MyTagBookingsScreen} />
    <Stack.Screen name="HostTrips"    component={HostTripsScreen}    />
    <Stack.Screen name="HostTripRun"  component={HostTripRunScreen}  />
    <Stack.Screen name="HostEarnings" component={HostEarningsScreen} />
    <Stack.Screen name="TagTerms"     component={TagTermsScreen}     />
    <Stack.Screen name="WomenVerify"  component={WomenVerifyScreen}  />
    <Stack.Screen name="TrackDriver"  component={TrackDriverScreen}  />
  </>
);

const HomeStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="Home"             component={HomeScreen}            />
    <Stack.Screen name="RequestRide"      component={RequestRideScreen}     />
    <Stack.Screen name="RequestDelivery"  component={RequestDeliveryScreen} />
    <Stack.Screen name="NearbyDrivers"    component={NearbyDriversScreen}   />
    <Stack.Screen name="NearbyPartners"   component={NearbyPartnersScreen}  />
    <Stack.Screen name="RideTracking"     component={RideTrackingScreen}    />
    <Stack.Screen name="DeliveryTracking" component={DeliveryTrackingScreen}/>
    <Stack.Screen name="RateRide"         component={RateRideScreen}        options={{ presentation: 'modal' }} />
    <Stack.Screen name="RateDelivery"     component={RateDeliveryScreen}    options={{ presentation: 'modal' }} />
    <Stack.Screen name="Mail" component={MailScreen} />
    <Stack.Screen name="Notifications"    component={NotificationsScreen}   />
    <Stack.Screen name="Support"          component={SupportScreen}         />
    <Stack.Screen name="SubmitTicket"     component={SubmitTicketScreen}    />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"        component={MyTicketsScreen}       />
    <Stack.Screen name="TicketDetail"     component={TicketDetailScreen}    />
    <Stack.Screen name="Legal"            component={LegalScreen}           />
    <Stack.Screen name="MyOrganisation"   component={MyOrganisationScreen}  />
    <Stack.Screen name="Offers"           component={OffersScreen}          />
    <Stack.Screen name="OfferDetail"      component={OfferDetailScreen}     />
    <Stack.Screen name="PayLaterOffer"    component={PayLaterOfferScreen}   />
    {tripScreens}
  </Stack.Navigator>
);

const HistoryStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="HistoryHome"  component={HistoryScreen}      />
    <Stack.Screen name="RideTracking"     component={RideTrackingScreen}     />
    <Stack.Screen name="DeliveryTracking" component={DeliveryTrackingScreen} />
    <Stack.Screen name="RateRide"     component={RateRideScreen}     options={{ presentation: 'modal' }} />
    <Stack.Screen name="RateDelivery" component={RateDeliveryScreen} options={{ presentation: 'modal' }} />
    <Stack.Screen name="Support"      component={SupportScreen}      />
    <Stack.Screen name="SubmitTicket" component={SubmitTicketScreen} />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"    component={MyTicketsScreen}    />
    <Stack.Screen name="TicketDetail" component={TicketDetailScreen} />
    <Stack.Screen name="Legal"        component={LegalScreen}        />
    {tripScreens}
    <Stack.Screen name="NearbyDrivers"    component={NearbyDriversScreen}   />
    <Stack.Screen name="NearbyPartners"   component={NearbyPartnersScreen}  />
  </Stack.Navigator>
);

const WalletStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="WalletHome"   component={WalletScreen}       />
    <Stack.Screen name="WalletTopUp"  component={WalletTopUpScreen}  />
    <Stack.Screen name="BillPay"      component={BillPayScreen}      />
    <Stack.Screen name="Savings"      component={SavingsScreen}      />
    <Stack.Screen name="Transfer"     component={TransferScreen}     />
    <Stack.Screen name="Withdraw"     component={WithdrawalScreen}   />
    <Stack.Screen name="TransactionHistory"  component={TransactionHistoryScreen}   />
    <Stack.Screen name="Support"      component={SupportScreen}      />
    <Stack.Screen name="SubmitTicket" component={SubmitTicketScreen} />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"    component={MyTicketsScreen}    />
    <Stack.Screen name="TicketDetail" component={TicketDetailScreen} />
    <Stack.Screen name="Legal"        component={LegalScreen}        />
  </Stack.Navigator>
);

const ProfileStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="ProfileHome"    component={ProfileScreen}        />
    <Stack.Screen name="EditProfile"    component={EditProfileScreen}    />
    <Stack.Screen name="MyOrganisation" component={MyOrganisationScreen} />
    <Stack.Screen name="ApplyToEarn"    component={ApplyToEarnScreen}    />
    <Stack.Screen name="Mail" component={MailScreen} />
    <Stack.Screen name="Notifications"  component={NotificationsScreen}  />
    <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
    <Stack.Screen name="AppFeedback"    component={AppFeedbackScreen}    />
    <Stack.Screen name="Support"        component={SupportScreen}        />
    <Stack.Screen name="SubmitTicket"   component={SubmitTicketScreen}   />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"      component={MyTicketsScreen}      />
    <Stack.Screen name="TicketDetail"   component={TicketDetailScreen}   />
    <Stack.Screen name="DeleteAccount"  component={DeleteAccountScreen} />
    <Stack.Screen name="Legal"          component={LegalScreen}          options={{ headerShown: false }} />
    <Stack.Screen name="RideTracking"     component={RideTrackingScreen}    />
    <Stack.Screen name="DeliveryTracking" component={DeliveryTrackingScreen}/>
    <Stack.Screen name="RateRide"         component={RateRideScreen}        options={{ presentation: 'modal' }} />
    <Stack.Screen name="RateDelivery"     component={RateDeliveryScreen}    options={{ presentation: 'modal' }} />
    <Stack.Screen name="NearbyDrivers"    component={NearbyDriversScreen}   />
    <Stack.Screen name="NearbyPartners"   component={NearbyPartnersScreen}  />
  </Stack.Navigator>
);

// ── GlassTabBar background ────────────────────────────────────────────────────
const GlassTabBar = ({ mode }) => {
  const darkMode = mode === 'dark';
  const style = {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: darkMode ? 'rgba(4,4,4,0.94)' : 'rgba(252,252,252,0.96)',
  };
  if (Platform.OS === 'ios') {
    return <BlurView intensity={darkMode ? 80 : 60} tint={darkMode ? 'dark' : 'light'} style={style} />;
  }
  return <View style={style} />;
};

// ── WalletBadge ───────────────────────────────────────────────────────────────
const WalletBadge = ({ balance, focused, darkMode }) => {
  const { currencySymbol } = useCurrency();
  const scaleA = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (balance !== null) {
      Animated.spring(scaleA, { toValue: 1, useNativeDriver: true, tension: 90, friction: 10 }).start();
    }
  }, [balance]);

  if (balance === null) return null;

  const fmt = (n) => {
    if (n >= 1_000_000) return `${currencySymbol}${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000)     return `${currencySymbol}${(n / 1_000).toFixed(1)}k`;
    return `${currencySymbol}${Math.round(n)}`;
  };

  const bgColor  = darkMode
    ? (focused ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.10)')
    : (focused ? 'rgba(0,0,0,0.11)'       : 'rgba(0,0,0,0.07)');
  const txtColor = darkMode
    ? (focused ? '#FFFFFF' : 'rgba(255,255,255,0.55)')
    : (focused ? '#000000' : 'rgba(0,0,0,0.45)');

  return (
    <Animated.View style={[wb.pill, { backgroundColor: bgColor, transform: [{ scale: scaleA }] }]}>
      <Text style={[wb.txt, { color: txtColor }]} numberOfLines={1}>{fmt(balance)}</Text>
    </Animated.View>
  );
};

const wb = StyleSheet.create({
  pill: { borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1.5, marginBottom: 2, alignSelf: 'center' },
  txt:  { fontSize: 9, fontWeight: '700', letterSpacing: 0.2 },
});

// ── CustomerNavigator ─────────────────────────────────────────────────────────
const CustomerNavigator = () => {
  const { theme, mode } = useTheme();
  const { t }    = useTranslation();
  const insets   = useSafeAreaInsets();
  const darkMode = mode === 'dark';

  const [walletBalance, setWalletBalance] = useState(null);

  useEffect(() => {
    fetchBalance();
    const interval = setInterval(fetchBalance, 60_000);
    return () => clearInterval(interval);
  }, []);

  const fetchBalance = async () => {
    try {
      const res = await walletAPI.getWallet();
      const bal = res?.data?.balance ?? res?.balance ?? null;
      if (bal !== null) setWalletBalance(Number(bal));
    } catch {
      // Silent — badge stays hidden
    }
  };

  const TAB_CONTENT_H = 54;
  const EXTRA_BOTTOM  = Platform.OS === 'android' ? 16 : 0;
  const tabBarHeight  = TAB_CONTENT_H + insets.bottom + EXTRA_BOTTOM;

  return (
    <ScrollProvider>
      <Tab.Navigator
        tabBar={props => <AnimatedTabBar {...props} />}
        screenOptions={({ route }) => ({
          headerShown: false,

          tabBarIcon: ({ focused, color }) => {
            const icons = {
              HomeTab:    focused ? 'home'   : 'home-outline',
              HistoryTab: focused ? 'time'   : 'time-outline',
              WalletTab:  focused ? 'wallet' : 'wallet-outline',
              ProfileTab: focused ? 'person' : 'person-outline',
            };

            if (route.name === 'WalletTab') {
              return (
                <View style={tb.walletWrap}>
                  <WalletBadge balance={walletBalance} focused={focused} darkMode={darkMode} />
                  <View style={focused
                    ? [tb.iconActive, { backgroundColor: darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)' }]
                    : tb.icon
                  }>
                    <Ionicons name={icons[route.name]} size={focused ? 20 : 22} color={color} />
                  </View>
                </View>
              );
            }

            return (
              <View style={focused
                ? [tb.iconActive, { backgroundColor: darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)' }]
                : tb.icon
              }>
                <Ionicons name={icons[route.name]} size={focused ? 20 : 22} color={color} />
              </View>
            );
          },

          tabBarActiveTintColor:   theme.foreground,
          tabBarInactiveTintColor: darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)',

          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: '700',
            letterSpacing: 0.3,
            marginTop: 2,
          },

          tabBarStyle: {
            position: 'absolute',
            backgroundColor: 'transparent',
            borderTopColor: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
            borderTopWidth: StyleSheet.hairlineWidth,
            height: tabBarHeight,
            paddingBottom: EXTRA_BOTTOM + 4,
            paddingTop: 8,
            paddingHorizontal: 10,
            elevation: 0,
          },

          tabBarBackground: () => <GlassTabBar mode={mode} />,
        })}

        screenListeners={({ route }) => ({
          focus: () => {
            if (route.name === 'WalletTab') fetchBalance();
          },
        })}
      >
        <Tab.Screen name="HomeTab"    component={HomeStack}    options={{ title: t('tabs.home')    }} />
        <Tab.Screen name="HistoryTab" component={HistoryStack} options={{ title: t('tabs.history') }} />
        <Tab.Screen name="WalletTab"  component={WalletStack}  options={{ title: t('tabs.wallet')  }} />
        <Tab.Screen name="ProfileTab" component={ProfileStack} options={{ title: t('tabs.profile') }} />
      </Tab.Navigator>
    </ScrollProvider>
  );
};

export default CustomerNavigator;

const tb = StyleSheet.create({
  icon:       { width: 32, height: 32, justifyContent: 'center', alignItems: 'center' },
  iconActive: { width: 40, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  walletWrap: { alignItems: 'center', justifyContent: 'flex-end' },
});