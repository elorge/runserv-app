// mobile/src/screens/Customer/HomeScreen.js
// ── Bolt-style: Map background + draggable bottom sheet ───────────────────────
import MailButton from '../../components/MailButton';
import React, {
  useState, useEffect, useRef, useCallback,
} from 'react';
import { useActiveTrip } from '../../hooks/useActiveTrip';
import {
  View, Text, TouchableOpacity, StyleSheet,
  StatusBar, Dimensions, Animated, ActivityIndicator,
  Image, Alert, Platform, Modal, SafeAreaView, ScrollView,
  TextInput, PanResponder,
  RefreshControl,                               // ← ADDED
} from 'react-native';
import MapView from '../../components/SmartMapView';
import * as Location from 'expo-location';
import { LinearGradient }    from 'expo-linear-gradient';
import { Ionicons }          from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth }           from '../../context/AuthContext';
import { useTheme }          from '../../context/ThemeContext';
import { useCountryConfig } from '../../context/CountryConfigContext';
import { useCountryCenter, regionAround, sampleDropoffFrom } from '../../utils/countryGeo';
import { useTranslation }    from 'react-i18next';
import { rideAPI, deliveryAPI } from '../../services/api';
import { useTagAlong } from '../../hooks/useTagAlong';
import { useTravel } from '../../hooks/useTravel';
import ActiveRideBanner      from '../../components/ActiveRideBanner';
import ActiveDeliveryBanner  from '../../components/ActiveDeliveryBanner';
import MaintenanceBanner     from '../../components/MaintenanceBanner';
import OffersEntryCard       from '../../components/OffersEntryCard';
import ResumeTripCard        from '../../components/ResumeTripCard';
import AdsCarousel           from '../../components/AdsCarousel';
import LanguageToggle        from '../../components/LanguageToggle';
import { checkMaintenance }  from '../../utils/maintenanceCheck';
import { useOrgAccount, clearOrgCache } from '../../hooks/useOrgAccount';
import { useCurrency }     from '../../context/CurrencyContext';
import { usePayLater }     from '../../hooks/usePayLater';
import PayLaterBanner      from '../../components/PayLaterBanner';
import { useInactivityLogout } from '../../hooks/useInactivityLogout';
import { CommonActions }     from '@react-navigation/native';

import { resolveVehicleIconKey, vehicleIconSource, vehicleIconSize } from '../../utils/vehicleIcons';

const { width, height } = Dimensions.get('window');
const H_PAD = 16;

const SHEET_EXPANDED  = height * 0.92;
const SHEET_COLLAPSED = height * 0.78;
const COLLAPSED_Y     = SHEET_EXPANDED - SHEET_COLLAPSED;

const TAB_CONTENT_H = 54;
const TAB_H         = Platform.OS === 'android'
  ? TAB_CONTENT_H + 16
  : TAB_CONTENT_H;

// ── Service tiles (Ride · Send · Business Travel) ─────────────────────────────
// Each tile opens an EXISTING flow; the Home screen holds no booking logic of its own.
const buildServices = ({ nav, maint, warn, t, orgState }) => {
  const guard = (fn) => () => { if (maint.isOn) { warn(); return; } fn(); };
  return [
    { id: 'ride', iconKey: resolveVehicleIconKey('CAR'),
      label: t('home.serviceRidesLabel'), sub: t('home.serviceRidesSub'),
      onPress: guard(() => nav.navigate('RequestRide')) },
    { id: 'send', iconKey: resolveVehicleIconKey('VAN', { cargo: true }),
      label: t('home.serviceSendLabel'), sub: t('home.serviceSendSub'),
      onPress: guard(() => nav.navigate('RequestDelivery')) },
    { id: 'business', iconKey: resolveVehicleIconKey('CAR', { colour: 'black' }),
      label: t('home.serviceBusinessLabel', { defaultValue: 'Business Travel' }), sub: orgState.tileSub,
      // Eligible staff book through the normal ride flow (the company payer is preselected there);
      // everyone else goes to the organisation page, which explains status and how to link.
      onPress: guard(() => (orgState.canBook ? nav.navigate('RequestRide') : nav.navigate('MyOrganisation'))) },
    // Couriers is no longer a Home tile (that space is the ads box); "Nearby couriers" stays in the drawer menu.
  ];
};

// ── DrawerMenu ────────────────────────────────────────────────────────────────
const DrawerMenu = ({ visible, onClose, navigation, user, theme, mode, userCoords }) => {
  const { logout } = useAuth();
  const { t } = useTranslation();
  const countryCenter = useCountryCenter();
  const slideA = useRef(new Animated.Value(-320)).current;
  const bgA    = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(slideA, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }),
        Animated.timing(bgA, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.spring(slideA, { toValue: -320, useNativeDriver: true, tension: 100, friction: 14 }),
        Animated.timing(bgA, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start();
    }
  }, [visible]);

  const go = (dest, params) => {
    onClose();
    setTimeout(() => {
      if (['WalletTab', 'ProfileTab', 'HistoryTab'].includes(dest)) {
        navigation.getParent()?.navigate(dest);
      } else {
        navigation.navigate(dest, params);
      }
    }, 250);
  };

  const handleLogout = () => {
    onClose();
    setTimeout(async () => {
      Alert.alert(t('home.signOutTitle'), t('home.signOutBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('ui.HomeScreen.signOut'), style: 'destructive',
          onPress: async () => {
            await logout();
            const rootNav = navigation.getParent()?.getParent();
            const targetNav = rootNav ?? navigation;
            targetNav.dispatch(CommonActions.reset({
              index: 0,
              routes: [{ name: 'Auth', state: { routes: [{ name: 'Login' }] } }],
            }));
          },
        },
      ]);
    }, 300);
  };

  const MENU_ITEMS = [
    { icon: 'home-outline',          label: t('home.menuHome'),             dest: null },
    { icon: 'car-outline',           label: t('home.menuBookRide'),      dest: 'RequestRide' },
    { icon: 'cube-outline',          label: t('home.menuSendPackage'),   dest: 'RequestDelivery' },
    { icon: 'people-outline',        label: t('home.menuNearbyDrivers'),   dest: 'NearbyDrivers',
      params: { pickupAddress: '', pickupLat: userCoords?.lat ?? countryCenter.lat, pickupLng: userCoords?.lng ?? countryCenter.lng, dropoffAddress: '',
                dropoffLat: sampleDropoffFrom(userCoords?.lat ?? countryCenter.lat, userCoords?.lng ?? countryCenter.lng).lat,
                dropoffLng: sampleDropoffFrom(userCoords?.lat ?? countryCenter.lat, userCoords?.lng ?? countryCenter.lng).lng, vehicleType: 'CAR' } },
    { icon: 'bicycle-outline',       label: t('home.menuNearbyCouriers'),  dest: 'NearbyPartners',
      params: { pickupLat: userCoords?.lat ?? countryCenter.lat, pickupLng: userCoords?.lng ?? countryCenter.lng, pickupAddress: '' } },
    { icon: 'time-outline',          label: t('home.menuMyHistory'),       dest: 'HistoryTab' },
    { icon: 'wallet-outline',        label: t('home.menuWallet'),           dest: 'WalletTab' },
    { icon: 'notifications-outline', label: t('home.menuNotifications'),    dest: 'Notifications' },
    { icon: 'headset-outline',       label: t('home.menuSupport'),          dest: 'Support' },
    { icon: 'person-outline',        label: t('home.menuProfile'),          dest: 'ProfileTab' },
  ];

  if (!visible) return null;
  const darkMode = mode === 'dark';
  const panelBg  = darkMode ? 'rgba(8,8,8,0.96)' : 'rgba(255,255,255,0.98)';
  const border   = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  return (
    <Modal transparent visible={visible} animationType="none" onRequestClose={onClose}>
      <Animated.View style={[dm.scrim, { opacity: bgA }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[dm.panel, { backgroundColor: panelBg, borderRightColor: border, transform: [{ translateX: slideA }] }]}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={[dm.userHeader, { borderBottomColor: border }]}>
            <View style={[dm.avatar, { backgroundColor: darkMode ? 'rgba(255,255,255,0.07)' : '#F0F0F0' }]}>
              {user?.profileImage
                ? <Image source={{ uri: user.profileImage }} style={dm.avatarImg} />
                : <Text style={[dm.avatarTxt, { color: theme.foreground }]}>{user?.firstName?.[0]}{user?.lastName?.[0]}</Text>
              }
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[dm.userName, { color: theme.foreground }]} numberOfLines={1}>{user?.firstName} {user?.lastName}</Text>
              <Text style={[dm.userEmail, { color: theme.hint }]} numberOfLines={1}>{user?.email}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={[dm.closeBtn, { backgroundColor: darkMode ? 'rgba(255,255,255,0.06)' : '#F5F5F5', borderColor: border }]}>
              <Ionicons name="close" size={18} color={theme.foreground} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
            <View style={{ paddingVertical: 8 }}>
              {MENU_ITEMS.map((item, i) => (
                <TouchableOpacity key={i} style={[dm.menuItem, { borderBottomColor: border }]} onPress={() => item.dest ? go(item.dest, item.params) : onClose()} activeOpacity={0.7}>
                  <View style={[dm.menuIcon, { backgroundColor: darkMode ? 'rgba(255,255,255,0.06)' : '#F5F5F5' }]}>
                    <Ionicons name={item.icon} size={18} color={theme.foreground} />
                  </View>
                  <Text style={[dm.menuLabel, { color: theme.foreground }]}>{item.label}</Text>
                  <Ionicons name="chevron-forward" size={14} color={theme.hint} />
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
          <TouchableOpacity style={[dm.logoutRow, { borderTopColor: border }]} onPress={handleLogout} activeOpacity={0.7}>
            <View style={[dm.menuIcon, { backgroundColor: 'rgba(224,85,85,0.10)' }]}>
              <Ionicons name="log-out-outline" size={18} color="#E05555" />
            </View>
            <Text style={dm.logoutTxt}>{t('home.signOut')}</Text>
          </TouchableOpacity>
          <View style={[dm.footer, { borderTopColor: border }]}>
            <Text style={[dm.footerTxt, { color: theme.hint }]}>{t('home.footerTagline')}</Text>
          </View>
        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
};

const dm = StyleSheet.create({
  scrim:      { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)' },
  panel:      { position: 'absolute', top: 0, left: 0, bottom: 0, width: 300, borderRightWidth: 1 },
  userHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, paddingTop: 24, borderBottomWidth: 1 },
  avatar:     { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', overflow: 'hidden', flexShrink: 0 },
  avatarImg:  { width: 48, height: 48 },
  avatarTxt:  { fontSize: 16, fontWeight: '800' },
  userName:   { fontSize: 15, fontWeight: '800', marginBottom: 2 },
  userEmail:  { fontSize: 12 },
  closeBtn:   { width: 34, height: 34, borderRadius: 10, borderWidth: 1, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  menuItem:   { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  menuIcon:   { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  menuLabel:  { flex: 1, fontSize: 14, fontWeight: '600' },
  logoutRow:  { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth },
  logoutTxt:  { flex: 1, fontSize: 14, fontWeight: '700', color: '#E05555' },
  footer:     { padding: 20, borderTopWidth: 1 },
  footerTxt:  { fontSize: 11, textAlign: 'center' },
});

// ── ServiceIcon ───────────────────────────────────────────────────────────────
const ServiceIcon = ({ item, theme, darkMode }) => (
  <TouchableOpacity style={si.wrap} onPress={item.onPress} activeOpacity={0.8}>
    <View style={[si.iconBox, { backgroundColor: darkMode ? 'rgba(255,255,255,0.06)' : '#F2F2F2' }]}>
      <item.IconComponent size={52} />
    </View>
    <Text style={[si.label, { color: theme.foreground }]}>{item.label}</Text>
    <Text style={[si.sub, { color: theme.hint }]}>{item.sub}</Text>
  </TouchableOpacity>
);

const si = StyleSheet.create({
  wrap:    { alignItems: 'center', width: 72 },
  iconBox: { width: 64, height: 64, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: 2, overflow: 'hidden' },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 2, textAlign: 'center' },
  sub:   { fontSize: 10, fontWeight: '500', textAlign: 'center' },
});

// ── RecentItem ────────────────────────────────────────────────────────────────
const RecentItem = ({ address, subtext, onPress, theme, darkMode, last }) => (
  <TouchableOpacity
    style={[ri.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)' }]}
    onPress={onPress}
    activeOpacity={0.7}
  >
    <View style={[ri.iconWrap, { backgroundColor: darkMode ? 'rgba(255,255,255,0.06)' : '#F2F2F2' }]}>
      <Ionicons name="time-outline" size={16} color={theme.hint} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[ri.addr, { color: theme.foreground }]} numberOfLines={1}>{address}</Text>
      <Text style={[ri.sub,  { color: theme.hint }]}       numberOfLines={1}>{subtext}</Text>
    </View>
    <Ionicons name="chevron-forward" size={14} color={theme.hint} style={{ opacity: 0.5 }} />
  </TouchableOpacity>
);

const ri = StyleSheet.create({
  row:      { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  iconWrap: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  addr:     { fontSize: 13, fontWeight: '600', marginBottom: 2 },
  sub:      { fontSize: 11 },
});

// ── New home components ──────────────────────────────────────────────────────
const TILE_GAP = 12;
const TILE_W = (width - H_PAD * 2 - TILE_GAP) / 2;

// Artwork is top-down and faces north. On Home it is tilted toward the tile's top-right corner, and sized from the same
// per-vehicle table the map uses, so a van never looks smaller than a motorcycle.
const ART_TILT = '32deg';
const ART_SCALE = 1.6;
const ServiceTile = ({ item, theme, wide = false }) => {
  const art = Math.min(96, Math.round(vehicleIconSize(item.iconKey) * ART_SCALE));
  return (
    <TouchableOpacity
      style={[tl.tile, wide && tl.wide, { width: wide ? width - H_PAD * 2 : TILE_W, backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
      onPress={item.onPress} activeOpacity={0.85} accessibilityRole="button"
      accessibilityLabel={`${item.label}. ${item.sub}`}
    >
      <Image source={vehicleIconSource(item.iconKey)} accessible={false} resizeMode="contain"
        style={[tl.art, { width: art, height: art, transform: [{ rotate: ART_TILT }] }]} />
      <Text style={[tl.label, { color: theme.foreground }]} numberOfLines={1}>{item.label}</Text>
      <Text style={[tl.sub, { color: theme.hint }]} numberOfLines={2}>{item.sub}</Text>
    </TouchableOpacity>
  );
};

/**
 * Organisation travel module. Every state comes from GET /corporate/my-account (via useOrgAccount);
 * nothing is assumed on the client. It never implies funds or approval that the backend has not confirmed.
 */
const OrgModule = ({ org, loading, theme, formatMoney, onBook, onOpen, t }) => {
  if (loading || !org) return null;
  const status = org.status ?? 'NONE';
  const name = org.organisation?.name;
  let icon = null, title, sub, cta, onCta, subdued = false; // icon === null -> company car artwork

  if (status === 'ACTIVE' && org.canBookNow) {
    const pass = org.approvals?.some((a) => a.status === 'APPROVED');
    title = name ?? t('home.orgYourCompany', { defaultValue: 'Your company' });
    sub = pass ? t('home.orgPassReady', { defaultValue: 'A manager-approved trip is ready to book.' })
      : (org.monthlyLimit != null
        ? t('home.orgLeft', { defaultValue: '{{left}} left of {{limit}} this month', left: formatMoney(org.remaining), limit: formatMoney(org.monthlyLimit) })
        : t('home.orgAvailable', { defaultValue: 'Company-paid travel is available to you.' }));
    cta = t('home.orgBook', { defaultValue: 'Book company trip' }); onCta = onBook;
  } else if (status === 'ACTIVE') {
    icon = 'information-circle-outline';
    title = name ?? t('home.orgYourCompany', { defaultValue: 'Your company' });
    sub = org.blockedReason ?? t('home.orgRestricted', { defaultValue: 'Company travel is not available right now.' });
    cta = t('home.orgDetails', { defaultValue: 'View details' }); onCta = onOpen;
  } else if (status === 'PENDING') {
    icon = 'time-outline';
    title = t('home.orgPendingTitle', { defaultValue: 'Company request sent' });
    sub = t('home.orgPendingSub', { defaultValue: 'Waiting for your organisation to approve you. We will notify you.' });
    cta = t('home.orgViewRequest', { defaultValue: 'View request' }); onCta = onOpen;
  } else {
    subdued = true;
    title = status === 'REJECTED' ? t('home.orgRejectedTitle', { defaultValue: 'Company request not approved' })
      : t('home.orgJoinTitle', { defaultValue: 'Travel for work?' });
    sub = status === 'REJECTED' ? t('home.orgRejectedSub', { defaultValue: 'You can check the details or try again with your company code.' })
      : t('home.orgJoinSub', { defaultValue: 'Link your company account to book trips your employer pays for.' });
    cta = t('home.orgJoinCta', { defaultValue: 'Use company code' }); onCta = onOpen;
  }

  return (
    <View style={[og.card, { backgroundColor: subdued ? 'transparent' : theme.backgroundAlt, borderColor: theme.border, borderStyle: subdued ? 'dashed' : 'solid' }]}>
      <View style={[og.iconWrap, { backgroundColor: theme.accent + '1F' }]}>
        {icon
          ? <Ionicons name={icon} size={22} color={theme.accent} />
          : <Image source={vehicleIconSource('car_black')} accessible={false} resizeMode="contain" style={og.car} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[og.title, { color: theme.foreground }]} numberOfLines={1}>{title}</Text>
        <Text style={[og.sub, { color: theme.hint }]} numberOfLines={3}>{sub}</Text>
      </View>
      <TouchableOpacity onPress={onCta} accessibilityRole="button" accessibilityLabel={cta}
        style={[og.cta, subdued ? { borderWidth: 1, borderColor: theme.border } : { backgroundColor: theme.accent }]}>
        <Text style={[og.ctaTxt, { color: subdued ? theme.foreground : theme.accentFg }]} numberOfLines={1}>{cta}</Text>
      </TouchableOpacity>
    </View>
  );
};

const ACTIVE_RIDE = ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];
const ACTIVE_DELIVERY = ['PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'];
const prettyStatus = (v) => String(v ?? '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// ─────────────────────────────────────────────────────────────────────────────
// MAIN HOME SCREEN: hybrid mobility hub (header · where to · services · organisation · activity)
// ─────────────────────────────────────────────────────────────────────────────
export default function HomeScreen({ navigation }) {
  const { user }        = useAuth();
  const { theme, mode } = useTheme();
  const { t }           = useTranslation();
  const countryCenter   = useCountryCenter();
  const { formatMoney } = useCurrency();
  const { org, loading: orgLoading, refresh: refreshOrg } = useOrgAccount();
  const payLater = usePayLater();
  const homeMapRef      = useRef(null);
  const [homeMapReady, setHomeMapReady] = useState(false);
  const insets          = useSafeAreaInsets();
  const darkMode        = mode === 'dark';

  useInactivityLogout();

  const [drawerOpen,      setDrawerOpen]      = useState(false);
  const [rideHistory,     setRideHistory]     = useState([]);
  const [deliveryHistory, setDeliveryHistory] = useState([]);
  const [activeRide,      setActiveRide]      = useState(null);
  useActiveTrip('customer-ride-home', !!activeRide);
  const [activeDelivery,  setActiveDelivery]  = useState(null);
  const [maintenance,     setMaintenance]     = useState({ isOn: false, isScheduled: false, message: '', endsAt: null });
  const [historyLoading,  setHistoryLoading]  = useState(true);
  const [refreshing,      setRefreshing]      = useState(false);
  const [loadError,       setLoadError]       = useState(false);
  const [userCoords,      setUserCoords]      = useState(null);
  const [adsTick,         setAdsTick]         = useState(0);   // bumps on focus / pull-to-refresh so the ads reload
  const [focused,         setFocused]         = useState(true); // the ads box stops swiping while another screen is on top

  const fadeA = useRef(new Animated.Value(0)).current;

  // ── Data: active trips, recent history, maintenance, organisation ─────────
  const fetchAll = useCallback(async (isPull = false) => {
    try {
      const [rideRes, deliveryRes, rideHistRes, delHistRes] = await Promise.allSettled([
        rideAPI.getActiveRide(),
        deliveryAPI.getActiveDelivery(),
        rideAPI.getRideHistory?.({ limit: 8 }),
        deliveryAPI.getDeliveryHistory?.({ limit: 8 }),
      ]);
      // Offline / server down: say so instead of silently showing stale or empty data.
      setLoadError([rideRes, deliveryRes, rideHistRes, delHistRes].every((r) => r.status === 'rejected'));

      if (rideRes.status === 'fulfilled') {
        const ride = rideRes.value?.data?.ride ?? rideRes.value?.ride ?? null;
        setActiveRide(ride && ACTIVE_RIDE.includes(ride.status) ? ride : null);
      }
      if (deliveryRes.status === 'fulfilled') {
        const del = deliveryRes.value?.data?.delivery ?? null;
        setActiveDelivery(del && ACTIVE_DELIVERY.includes(del.status) ? del : null);
      }
      if (rideHistRes.status === 'fulfilled') setRideHistory(rideHistRes.value?.data?.rides ?? rideHistRes.value?.rides ?? []);
      if (delHistRes.status === 'fulfilled') setDeliveryHistory(delHistRes.value?.data?.deliveries ?? delHistRes.value?.deliveries ?? []);

      setMaintenance(await checkMaintenance());
    } catch (e) {
      setLoadError(true);
    } finally {
      setHistoryLoading(false);
      setRefreshing(false);
      if (!isPull) Animated.timing(fadeA, { toValue: 1, duration: 350, useNativeDriver: true }).start();
    }
  }, [fadeA]);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  useEffect(() => navigation.addListener('focus', () => { setFocused(true); setAdsTick((n) => n + 1); fetchAll(true); clearOrgCache(); refreshOrg(); payLater.refresh(); }), [navigation, fetchAll, refreshOrg, payLater.refresh]);
  useEffect(() => navigation.addListener('blur', () => setFocused(false)), [navigation]);
  const onRefresh = useCallback(() => { setAdsTick((n) => n + 1); setRefreshing(true); clearOrgCache(); refreshOrg(); fetchAll(true); }, [fetchAll, refreshOrg]);

  // One-off location for the map
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setUserCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      } catch { /* the map falls back to the country centre */ }
    })();
  }, []);
  useEffect(() => {
    if (!homeMapReady || !userCoords) return;
    homeMapRef.current?.animateToRegion({ latitude: userCoords.lat, longitude: userCoords.lng, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 600);
  }, [homeMapReady, userCoords]);

  const showMaintenanceAlert = () => {
    const endsMsg = maintenance.endsAt ? t('home.expectedBack', { datetime: new Date(maintenance.endsAt).toLocaleString('en-NG') }) : '';
    Alert.alert(t('home.maintenanceTitle'), maintenance.message + endsMsg);
  };
  const guard = (fn) => () => { if (maintenance.isOn) { showMaintenanceAlert(); return; } fn(); };

  const handleCancelRide = () => {
    Alert.alert(t('home.cancelRideTitle'), t('home.cancelRideBody'), [
      { text: t('home.keep'), style: 'cancel' },
      { text: t('home.cancelRide'), style: 'destructive', onPress: async () => {
          try { await rideAPI.cancelRide(activeRide.id, { reason: 'Customer cancelled from home screen' }); setActiveRide(null); }
          catch (err) { Alert.alert(t('home.errorTitle'), err?.response?.data?.message ?? t('home.couldNotCancelRide')); }
      } },
    ]);
  };
  const handleCancelDelivery = async () => {
    try { await deliveryAPI.cancelDelivery(activeDelivery.id, { reason: 'Customer cancelled from home screen' }); setActiveDelivery(null); }
    catch (err) { Alert.alert(t('home.errorTitle'), err?.response?.data?.message ?? t('home.couldNotCancelDelivery')); }
  };

  // ── Derived state ─────────────────────────────────────────────────────────
  const orgStatus = org?.status ?? 'NONE';
  const canBook   = orgStatus === 'ACTIVE' && !!org?.canBookNow;
  const tileSub   = orgLoading ? ' '
    : orgStatus === 'ACTIVE' ? (org?.organisation?.name ?? t('home.serviceBusinessSub', { defaultValue: 'Company trips' }))
    : orgStatus === 'PENDING' ? t('home.serviceBusinessPending', { defaultValue: 'Request pending' })
    : t('home.serviceBusinessLink', { defaultValue: 'Link your company' });
  const travel = useTravel();       // the Travel tile shows only when the server has switched Travel on for this country
  const tagAlong = useTagAlong();   // the tile shows only when the server has switched Tag Along on for this country
  const services = buildServices({ nav: navigation, maint: maintenance, warn: showMaintenanceAlert, t, orgState: { canBook, tileSub } });

  const recent = [
    ...rideHistory.filter((r) => !ACTIVE_RIDE.includes(r.status)).map((r) => ({
      id: `ride-${r.id}`, icon: 'car-outline', at: r.createdAt, address: r.dropoffAddress, status: r.status,
      onPress: () => navigation.navigate('RideTracking', { rideId: r.id }),
    })),
    ...deliveryHistory.filter((d) => !ACTIVE_DELIVERY.includes(d.status)).map((d) => ({
      id: `del-${d.id}`, icon: 'cube-outline', at: d.createdAt, address: d.dropoffAddress, status: d.status,
      onPress: () => navigation.navigate('DeliveryTracking', { deliveryId: d.id }),
    })),
  ].filter((x) => x.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 5);

  const hasMaintBanner = maintenance.isOn || maintenance.isScheduled;
  const hour  = new Date().getHours();
  const greet = hour < 12 ? t('home.goodMorning') : hour < 17 ? t('home.goodAfternoon') : t('home.goodEvening');
  const noActivity = !historyLoading && !activeRide && !activeDelivery && recent.length === 0;

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={darkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <DrawerMenu visible={drawerOpen} onClose={() => setDrawerOpen(false)} navigation={navigation} user={user} theme={theme} mode={mode} userCoords={userCoords} />

      {/* A. Header: menu, profile + greeting, language, notifications */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={[s.roundBtn, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]} onPress={() => setDrawerOpen(true)}
          accessibilityRole="button" accessibilityLabel={t('home.menuHome')}>
          <Ionicons name="menu-outline" size={22} color={theme.foreground} />
        </TouchableOpacity>
        <TouchableOpacity style={s.profile} onPress={() => navigation.getParent()?.navigate('ProfileTab')} accessibilityRole="button" accessibilityLabel={t('home.menuProfile')}>
          {user?.profileImage
            ? <Image source={{ uri: user.profileImage }} style={[s.avatar, { borderColor: theme.border }]} />
            : <View style={[s.avatar, s.avatarFallback, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                <Text style={[s.avatarTxt, { color: theme.foreground }]}>{user?.firstName?.[0]}{user?.lastName?.[0]}</Text>
              </View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.greet, { color: theme.hint }]} numberOfLines={1}>{greet}</Text>
            <Text style={[s.name, { color: theme.foreground }]} numberOfLines={1}>{user?.firstName}</Text>
          </View>
        </TouchableOpacity>
        <LanguageToggle theme={theme} darkMode={darkMode} size={44} />
        <MailButton theme={theme} />
        <TouchableOpacity style={[s.roundBtn, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]} onPress={() => navigation.navigate('Notifications')}
          accessibilityRole="button" accessibilityLabel={t('home.menuNotifications')}>
          <Ionicons name="notifications-outline" size={20} color={theme.foreground} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + TAB_H + 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
      >
        {hasMaintBanner && (
          <MaintenanceBanner message={maintenance.message} endsAt={maintenance.endsAt} scheduled={maintenance.isScheduled} />
        )}

        {loadError && (
          <View style={[s.notice, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={16} color={theme.hint} />
            <Text style={[s.noticeTxt, { color: theme.hint }]}>{t('home.offlineNotice', { defaultValue: 'You appear to be offline. Pull down to refresh.' })}</Text>
          </View>
        )}

        {/* Active trip / parcel come first: no duplicate requests, no stale status */}
        <Animated.View style={{ opacity: fadeA }}>
          {activeRide && (
            <ActiveRideBanner ride={activeRide} role="CUSTOMER" theme={theme}
              onPress={() => navigation.navigate('RideTracking', { rideId: activeRide.id })}
              onCancel={activeRide.status === 'REQUESTED' ? handleCancelRide : undefined} />
          )}
          {activeDelivery && (
            <ActiveDeliveryBanner delivery={activeDelivery} role="CUSTOMER" theme={theme}
              onPress={() => navigation.navigate('DeliveryTracking', { deliveryId: activeDelivery.id })}
              onCancel={activeDelivery.status === 'PENDING' ? handleCancelDelivery : undefined} />
          )}
          {!activeRide && !activeDelivery && <ResumeTripCard navigation={navigation} />}
        </Animated.View>

        {/* B. Map (context) + "Where to?" */}
        <View style={{ paddingHorizontal: H_PAD }}>
          <View style={[s.mapCard, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} pointerEvents="none" accessible={false}>
            <MapView ref={homeMapRef} onMapReady={() => setHomeMapReady(true)} style={StyleSheet.absoluteFill}
              initialRegion={{ latitude: userCoords?.lat ?? countryCenter.lat, longitude: userCoords?.lng ?? countryCenter.lng, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
              showsUserLocation showsMyLocationButton={false} scrollEnabled={false} zoomEnabled={false} />
          </View>
          <TouchableOpacity style={[s.where, { backgroundColor: theme.background, borderColor: theme.border, shadowColor: '#000' }]}
            onPress={guard(() => navigation.navigate('RequestRide'))} activeOpacity={0.88} accessibilityRole="button"
            accessibilityLabel={t('home.whereTo')}>
            <Ionicons name="search-outline" size={20} color={theme.accent} />
            <Text style={[s.whereTxt, { color: theme.foreground }]}>{t('home.whereTo')}</Text>
            <Ionicons name="chevron-forward" size={18} color={theme.hint} />
          </TouchableOpacity>
        </View>

        {/* C. Service hub */}
        <View style={[s.grid, { paddingHorizontal: H_PAD }]}>
          {services.filter((x) => x.id !== 'business').map((item) => <ServiceTile key={item.id} item={item} theme={theme} />)}
        </View>

        {/* Sponsored ads: full width, swipes by itself. Renders nothing when no ad is live. */}
        <AdsCarousel theme={theme} active={focused} refreshKey={adsTick} inset={H_PAD} />

        {/* Business Travel: full-width tile */}
        <View style={{ paddingHorizontal: H_PAD, marginBottom: 14 }}>
          {services.filter((x) => x.id === 'business').map((item) => <ServiceTile key={item.id} item={item} theme={theme} wide />)}
        </View>

        {travel.enabled && (
          <View style={{ paddingHorizontal: H_PAD, marginBottom: 14 }}>
            <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate('TravelHome')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: 18, padding: 16, borderColor: theme.border, backgroundColor: theme.card }}>
              <Ionicons name="airplane" size={26} color={theme.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }}>{t('travel.title', { defaultValue: 'Travel and Tours' })}</Text>
                <Text style={{ color: theme.hint, fontSize: 13 }}>{t('travel.tileSub', { defaultValue: 'Trips, tours and events. Pay small small.' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.hint} />
            </TouchableOpacity>
          </View>
        )}

        {tagAlong.enabled && (
          <View style={{ paddingHorizontal: H_PAD, marginBottom: 14 }}>
            <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate('TagAlongHome')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: 18, padding: 16, borderColor: theme.border, backgroundColor: theme.card }}>
              <Ionicons name="people" size={26} color={theme.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }}>{t('tag.title', { defaultValue: 'Tag along' })}</Text>
                <Text style={{ color: theme.hint, fontSize: 13 }}>{t('tag.tileSub', { defaultValue: 'Share a ride to work, or offer your empty seats' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.hint} />
            </TouchableOpacity>
          </View>
        )}

        {/* D. Organisation travel (conditional) */}
        <View style={{ paddingHorizontal: H_PAD }}>
          <OrgModule org={org} loading={orgLoading} theme={theme} formatMoney={formatMoney} t={t}
            onBook={guard(() => navigation.navigate('RequestRide'))} onOpen={() => navigation.navigate('MyOrganisation')} />
        </View>

        {/* Ride now, pay later: partner-bank offers, best rate first. Renders nothing unless an admin has switched it on and a bank is live. */}
        {payLater.enabled && (
          <PayLaterBanner offers={payLater.offers} theme={theme} formatMoney={formatMoney}
            onPressOffer={(offer) => navigation.navigate('PayLaterOffer', { offer })} />
        )}

        {/* Bank offers: renders nothing unless an approved, live offer exists */}
        <View style={{ paddingHorizontal: H_PAD }}>
          <OffersEntryCard theme={theme} onPress={() => navigation.navigate('Offers')} />
        </View>

        {/* F. Recent activity */}
        <View style={{ paddingHorizontal: H_PAD, marginTop: 8 }}>
          <View style={s.sectionRow}>
            <Text accessibilityRole="header" style={[s.section, { color: theme.foreground }]}>{t('home.recentTripsHeading')}</Text>
            {recent.length > 0 && (
              <TouchableOpacity onPress={() => navigation.getParent()?.navigate('HistoryTab')} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={[s.seeAll, { color: theme.accent }]}>{t('home.seeAll', { defaultValue: 'See all' })}</Text>
              </TouchableOpacity>
            )}
          </View>

          {historyLoading ? (
            <ActivityIndicator color={theme.accent} style={{ marginVertical: 20 }} />
          ) : noActivity ? (
            <View style={[s.empty, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]}>
              <Text style={[s.emptyTitle, { color: theme.foreground }]}>{t('home.emptyTitle', { defaultValue: 'No trips yet' })}</Text>
              <Text style={[s.emptySub, { color: theme.hint }]}>{t('home.emptySub', { defaultValue: 'Book your first ride or send a parcel. It only takes a minute.' })}</Text>
              <View style={s.emptyBtns}>
                <TouchableOpacity style={[s.emptyBtn, { backgroundColor: theme.accent }]} onPress={guard(() => navigation.navigate('RequestRide'))} accessibilityRole="button">
                  <Text style={{ color: theme.accentFg, fontWeight: '700' }}>{t('home.serviceRidesLabel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.emptyBtn, { borderWidth: 1, borderColor: theme.border }]} onPress={guard(() => navigation.navigate('RequestDelivery'))} accessibilityRole="button">
                  <Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('home.serviceSendLabel')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            recent.map((item, i) => (
              <TouchableOpacity key={item.id} onPress={item.onPress} activeOpacity={0.75} accessibilityRole="button"
                accessibilityLabel={`${item.address ?? ''}. ${prettyStatus(item.status)}`}
                style={[s.recentRow, i < recent.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}>
                <View style={[s.recentIcon, { backgroundColor: theme.backgroundAlt }]}><Ionicons name={item.icon} size={18} color={theme.hint} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.recentAddr, { color: theme.foreground }]} numberOfLines={1}>{item.address ?? t('home.unknownDestination', { defaultValue: 'Destination not recorded' })}</Text>
                  <Text style={[s.recentSub, { color: theme.hint }]} numberOfLines={1}>
                    {new Date(item.at).toLocaleDateString(undefined, { dateStyle: 'medium' })} · {prettyStatus(item.status)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.hint} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const tl = StyleSheet.create({
  tile:    { borderWidth: 1, borderRadius: 20, padding: 14, minHeight: 140, justifyContent: 'flex-end', overflow: 'hidden' },
  wide:    { minHeight: 112 },
  art:     { position: 'absolute', top: 4, right: 2 },
  label:   { fontSize: 15, fontWeight: '800' },
  sub:     { fontSize: 12, lineHeight: 16, marginTop: 2 },
});
const og = StyleSheet.create({
  card:     { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 12, flexWrap: 'wrap' },
  iconWrap: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  car:      { width: 46, height: 46, transform: [{ rotate: ART_TILT }] },
  title:    { fontSize: 14, fontWeight: '800' },
  sub:      { fontSize: 12, lineHeight: 17, marginTop: 2 },
  cta:      { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', width: '100%' },
  ctaTxt:   { fontSize: 14, fontWeight: '700' },
});
const s = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: H_PAD, paddingBottom: 10 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  profile: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 14, fontWeight: '800' },
  greet: { fontSize: 12 },
  name: { fontSize: 16, fontWeight: '800' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: H_PAD, marginBottom: 10, borderWidth: 1, borderRadius: 12, padding: 10 },
  noticeTxt: { flex: 1, fontSize: 12 },
  mapCard: { height: 150, borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  where: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, marginTop: -28, marginHorizontal: 12,
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.12, shadowRadius: 12, elevation: 5 },
  whereTxt: { flex: 1, fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: TILE_GAP, marginTop: 16, marginBottom: 14 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  section: { fontSize: 17, fontWeight: '800' },
  seeAll: { fontSize: 13, fontWeight: '700' },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10 },
  recentIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  recentAddr: { fontSize: 14, fontWeight: '700' },
  recentSub: { fontSize: 12, marginTop: 2 },
  empty: { borderWidth: 1, borderRadius: 18, padding: 18 },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, lineHeight: 19, marginTop: 4 },
  emptyBtns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  emptyBtn: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
