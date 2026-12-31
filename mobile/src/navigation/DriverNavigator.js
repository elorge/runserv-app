// mobile/src/navigation/DriverNavigator.js
import MailScreen from '../screens/Shared/MailScreen';
import React from 'react';
import { Platform } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { ScrollProvider } from '../context/ScrollContext';
import AnimatedTabBar from '../components/AnimatedTabBar';

import DriverDashboardScreen from '../screens/Driver/DriverDashboardScreen';
import IncomingRideQueueScreen from '../screens/Driver/IncomingRideQueueScreen';
import ActiveRideScreen from '../screens/Driver/ActiveRideScreen';
import FloorPriceScreen from '../screens/Driver/FloorPriceScreen';
import DriverHistoryScreen from '../screens/Driver/DriverHistoryScreen';
import EarningsScreen from '../screens/Driver/EarningsScreen';
import DriverDocumentsScreen from '../screens/Driver/DriverDocumentsScreen';
import RoadToOnlineScreen from '../screens/Shared/RoadToOnlineScreen';
import WalletTopUpScreen from '../screens/Shared/WalletTopUpScreen';
import BillPayScreen from '../screens/Customer/BillPayScreen';
import WithdrawalScreen from '../screens/Shared/WithdrawalScreen';
import TripChatScreen from '../screens/Shared/TripChatScreen';
import ProfileScreen from '../screens/Shared/ProfileScreen';
import EditProfileScreen from '../screens/Shared/EditProfileScreen';
import NotificationsScreen from '../screens/Shared/NotificationsScreen';
import ChangePasswordScreen from '../screens/Shared/ChangePasswordScreen';
import SupportScreen from '../screens/Shared/SupportScreen';
import SubmitTicketScreen from '../screens/Shared/SubmitTicketScreen';
import MyTicketsScreen from '../screens/Shared/MyTicketsScreen';
import TicketDetailScreen from '../screens/Shared/TicketDetailScreen';
import AppFeedbackScreen from '../screens/Shared/AppFeedbackScreen';
import LegalScreen from '../screens/Shared/LegalScreen';
import TransactionHistoryScreen from '../screens/Shared/TransactionHistoryScreen';
import RateRideScreen from '../screens/Customer/RateRideScreen';
import DeleteAccountScreen from '../screens/Shared/DeleteAccountScreen';

import DispatchStatusScreen from '../screens/Shared/DispatchStatusScreen';
import FleetCodeScreen from '../screens/Driver/FleetCodeScreen';
import LocationSharingScreen from '../screens/Shared/LocationSharingScreen';

import DriverRequestsScreen from '../screens/Driver/DriverRequestsScreen';

const Tab   = createBottomTabNavigator();
const Stack = createStackNavigator();

const DashboardStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="DriverDashboard"   component={DriverDashboardScreen}   />
    <Stack.Screen
      name="IncomingRideQueue"
      component={IncomingRideQueueScreen}
      options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
    />
    <Stack.Screen name="ActiveRide"        component={ActiveRideScreen}        />
    <Stack.Screen name="FloorPrice"        component={FloorPriceScreen}        />
    <Stack.Screen name="Mail" component={MailScreen} />
    <Stack.Screen name="Notifications"     component={NotificationsScreen}     />
    <Stack.Screen name="DriverDocuments"   component={DriverDocumentsScreen}   />
    <Stack.Screen name="RoadToOnline"      component={RoadToOnlineScreen}      />
    <Stack.Screen name="DispatchStatus"    component={DispatchStatusScreen}    />
    <Stack.Screen name="FleetCode"         component={FleetCodeScreen}         />
    <Stack.Screen name="LocationSharing"  component={LocationSharingScreen}  />
    <Stack.Screen name="DriverHistory"     component={DriverHistoryScreen}     />
    <Stack.Screen
      name="RateRide"
      component={RateRideScreen}
      options={{ presentation: 'modal' }}
    />
    <Stack.Screen name="Support"           component={SupportScreen}           />
    <Stack.Screen name="SubmitTicket"      component={SubmitTicketScreen}      />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"         component={MyTicketsScreen}         />
    <Stack.Screen name="TicketDetail"      component={TicketDetailScreen}      />
    <Stack.Screen name="Legal"             component={LegalScreen}             />
  </Stack.Navigator>
);

const EarningsStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="EarningsHome"       component={EarningsScreen}           />
    <Stack.Screen name="DriverHistory"      component={DriverHistoryScreen}      />
    <Stack.Screen
      name="RateRide"
      component={RateRideScreen}
      options={{ presentation: 'modal' }}
    />
    <Stack.Screen name="WalletTopUp"        component={WalletTopUpScreen}        />
    <Stack.Screen name="BillPay"            component={BillPayScreen}            />
    <Stack.Screen name="Withdrawal"         component={WithdrawalScreen}         />
    <Stack.Screen name="TransactionHistory" component={TransactionHistoryScreen} />
    <Stack.Screen name="Support"            component={SupportScreen}            />
    <Stack.Screen name="SubmitTicket"       component={SubmitTicketScreen}       />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"          component={MyTicketsScreen}          />
    <Stack.Screen name="TicketDetail"       component={TicketDetailScreen}       />
    <Stack.Screen name="Legal"              component={LegalScreen}              />
  </Stack.Navigator>
);

const ProfileStack = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="ProfileHome"    component={ProfileScreen}        />
    <Stack.Screen name="EditProfile"    component={EditProfileScreen}    />
    <Stack.Screen name="Mail" component={MailScreen} />
    <Stack.Screen name="Notifications"  component={NotificationsScreen}  />
    <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
    <Stack.Screen name="FloorPrice"     component={FloorPriceScreen}     />
    <Stack.Screen name="AppFeedback"    component={AppFeedbackScreen}    />
    <Stack.Screen name="Support"        component={SupportScreen}        />
    <Stack.Screen name="SubmitTicket"   component={SubmitTicketScreen}   />
    <Stack.Screen name="TripChat" component={TripChatScreen} />
    <Stack.Screen name="MyTickets"      component={MyTicketsScreen}      />
    <Stack.Screen name="TicketDetail"   component={TicketDetailScreen}   />
    <Stack.Screen name="DeleteAccount"  component={DeleteAccountScreen} />
    <Stack.Screen name="Legal"          component={LegalScreen}          options={{ headerShown: false }} />
  </Stack.Navigator>
);

const DriverNavigator = () => {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const TAB_CONTENT_H = 54;
  const EXTRA_BOTTOM  = Platform.OS === 'android' ? 16 : 0;
  const tabBarHeight  = TAB_CONTENT_H + insets.bottom + EXTRA_BOTTOM;

  return (
    <ScrollProvider>
      <Tab.Navigator
        tabBar={props => <AnimatedTabBar {...props} />}
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarIcon: ({ focused, color, size }) => {
            const icons = {
              DashboardTab: focused ? 'car-sport' : 'car-sport-outline',
              RequestsTab:  focused ? 'flash'     : 'flash-outline',
              EarningsTab:  focused ? 'wallet'    : 'wallet-outline',
              ProfileTab:   focused ? 'person'    : 'person-outline',
            };
            return <Ionicons name={icons[route.name]} size={size} color={color} />;
          },
          tabBarActiveTintColor:   theme.accent,
          tabBarInactiveTintColor: theme.hint,
          tabBarStyle: {
            position:        'absolute',
            backgroundColor: theme.background,
            borderTopColor:  theme.border,
            borderTopWidth:  1,
            height:          tabBarHeight,
            paddingBottom:   EXTRA_BOTTOM + 4,
            paddingTop:      8,
          },
          tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        })}
      >
        <Tab.Screen name="DashboardTab" component={DashboardStack} options={{ title: t('tabs.dashboard') }} />
        <Tab.Screen name="RequestsTab"  component={DriverRequestsScreen} options={{ title: t('tabs.requests') }} />
        <Tab.Screen name="EarningsTab"  component={EarningsStack}  options={{ title: t('tabs.earnings')  }} />
        <Tab.Screen name="ProfileTab"   component={ProfileStack}   options={{ title: t('tabs.profile')   }} />
      </Tab.Navigator>
    </ScrollProvider>
  );
};

export default DriverNavigator;