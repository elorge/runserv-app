// mobile/src/screens/Driver/DriverDashboardScreen.js
// Driver Home. The layout is the shared EarnerHomeLayout (also used by the courier home); this screen owns the DRIVER data and
// rules: profile and approval, going online, the live ride request events, the active ride, maintenance and the document prompt.
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert,
} from 'react-native';
import { Ionicons }                            from '@expo/vector-icons';
import { useSafeAreaInsets }                   from 'react-native-safe-area-context';
import * as Location                           from '../../shims/Location';
import { useCountryCenter }                    from '../../utils/countryGeo';
import { useAuth }                             from '../../context/AuthContext';
import { useTheme }                            from '../../context/ThemeContext';
import { useCurrency }                         from '../../context/CurrencyContext';
import { useTranslation }                      from 'react-i18next';
import { driverAPI, userAPI, walletAPI, rideAPI } from '../../services/api';
import DispatchStatusBanner from '../../components/DispatchStatusBanner';
import RoadCardHost from '../../components/earn/RoadCardHost';
import socketService                           from '../../services/socket';
import liveLocation                            from '../../services/liveLocation';
import LocationSharingRow                      from '../../components/LocationSharingRow';
import { isConsentRequiredError }              from '../../services/locationConsent';
import ActiveRideBanner                        from '../../components/ActiveRideBanner';
import { checkMaintenance }                    from '../../utils/maintenanceCheck';
import AsyncStorage                            from '@react-native-async-storage/async-storage';
import EarnerHomeLayout                        from '../../components/home/EarnerHomeLayout';
import useIncomingRequests                     from '../../components/home/useIncomingRequests';
import { summarizeToday, ROLE_DRIVER }         from '../../utils/earnerHome';
import { markOnlineNow, markOffline, readOnlineSince } from '../../services/onlineSince';
import { takeOpenDocuments }                   from '../../services/earnerSignup';

const PURPLE = '#A78BFA';

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const getRealLocation = async () => {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Location permission denied. Please enable location access in settings to go online.');
  }
  const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: loc.coords.latitude, lng: loc.coords.longitude };
};

// ─────────────────────────────────────────────────────────────────────────────
// BADGES
// ─────────────────────────────────────────────────────────────────────────────
const VerifiedBadge = ({ theme }) => {
  const { t } = useTranslation();
  return (
  <View style={[vb.wrap, { backgroundColor: theme.accent, borderColor: theme.border }]}>
    <Ionicons name="shield-checkmark" size={11} color={theme.accentFg} />
    <Text style={[vb.txt, { color: theme.accentFg }]}>{t('driverDashboard.verifiedDriver')}</Text>
  </View>
  );
};
const vb = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  txt:  { fontSize: 9, fontWeight: '900', letterSpacing: 1.5 },
});

const PendingBadge = ({ theme }) => {
  const { t } = useTranslation();
  return (
  <View style={[pb.wrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
    <Ionicons name="time-outline" size={11} color={theme.hint} />
    <Text style={[pb.txt, { color: theme.hint }]}>{t('driverDashboard.pendingApproval')}</Text>
  </View>
  );
};
const pb = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 20, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  txt:  { fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
});

const RejectedBadge = () => {
  const { t } = useTranslation();
  return (
  <View style={[rb.wrap, { backgroundColor: '#E0555518', borderColor: '#E05555' }]}>
    <Ionicons name="close-circle-outline" size={11} color="#E05555" />
    <Text style={[rb.txt, { color: '#E05555' }]}>{t('driverDashboard.applicationRejected')}</Text>
  </View>
  );
};
const rb = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 20, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  txt:  { fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
});

// ─────────────────────────────────────────────────────────────────────────────
// MAIN SCREEN
// ─────────────────────────────────────────────────────────────────────────────
export default function DriverDashboardScreen({ navigation }) {
  const { user }        = useAuth();
  const { theme, mode } = useTheme();
  const { formatMoney } = useCurrency();
  const { t }            = useTranslation();
  const insets          = useSafeAreaInsets();
  const darkMode        = mode === 'dark';

  const [isOnline,          setIsOnline]          = useState(false);
  const [toggling,          setToggling]          = useState(false);
  const [profile,           setProfile]           = useState(null);
  const [profileKnown,      setProfileKnown]      = useState(false); // true once the profile request has really answered (404 = no profile yet)
  const [stats,             setStats]             = useState(null);
  const [driverStats,       setDriverStats]       = useState(null);   // GET /drivers/stats: the acceptance figure
  const [walletBalance,     setWalletBalance]     = useState(null);
  const [todayData,         setTodayData]         = useState(null);   // GET /drivers/earnings?period=today, whole answer (fleet trips need the rows)
  const [onlineSince,       setOnlineSince]       = useState(null);   // when THIS phone last switched them online
  const [loading,           setLoading]           = useState(true);
  const [refreshing,        setRefreshing]        = useState(false);
  const [activeRide,        setActiveRide]        = useState(null);
  const [floorPriceActive,  setFloorPriceActive]  = useState(false);
  const [activeFloorAmount, setActiveFloorAmount] = useState(0);
  const [maintenance,       setMaintenance]       = useState({
    isOn: false, isScheduled: false, message: '', endsAt: null,
  });

  // Until GPS answers the map shows the person's own country (see CompactMap); Home never prompts for location, going online does.
  const countryCenter = useCountryCenter();

  const isApproved     = profile?.isApproved ?? false;
  const isRejected     = profile?.isRejected ?? false;

  const fetchData = useCallback(async (isPullRefresh = false) => {
    try {
      const [profileRes, statsRes, walletRes, earningsRes, activeRideRes, driverStatsRes] = await Promise.allSettled([
        driverAPI.getProfile(),
        userAPI.getStats(),
        walletAPI.getWallet(),
        driverAPI.getEarnings({ period: 'today' }),
        rideAPI.getActiveRide(),
        driverAPI.getStats(),
      ]);

      if (profileRes.status === 'rejected') {
        const er = profileRes.reason;
        if (er?.statusCode === 404 || er?.status === 404 || er?.response?.status === 404 || /not found/i.test(er?.message || '')) { setProfile(null); setProfileKnown(true); }
      }
      if (profileRes.status === 'fulfilled') {
        const p = profileRes.value?.data?.profile ?? profileRes.value?.profile ?? null;
        setProfileKnown(true);
        setProfile(p);
        setIsOnline(p?.isOnline ?? false);
        if (!p?.isOnline) markOffline(user?.id);   // the server says offline, so "online since" is over
        const floor = p?.preferredFloorPrice ?? 0;
        setFloorPriceActive(floor > 0);
        setActiveFloorAmount(floor);
      }
      if (statsRes.status    === 'fulfilled') setStats(statsRes.value?.data);
      if (walletRes.status   === 'fulfilled') setWalletBalance(walletRes.value?.data?.wallet?.balance ?? 0);
      if (earningsRes.status === 'fulfilled') setTodayData(earningsRes.value?.data ?? null);
      if (driverStatsRes.status === 'fulfilled') setDriverStats(driverStatsRes.value?.data ?? null);
      if (activeRideRes.status === 'fulfilled') {
        const ride = activeRideRes.value?.data?.ride ?? activeRideRes.value?.ride ?? null;
        setActiveRide(ride && ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(ride.status) ? ride : null);
      }
      const maint = await checkMaintenance();
      setMaintenance(maint);
    } catch {}
    finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => { fetchData(); }, []);
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => fetchData(false));
    return unsub;
  }, [navigation, fetchData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchData(true);
  }, [fetchData]);

  useEffect(() => {
    const showDocPrompt = async () => {
      try {
        const seen = await AsyncStorage.getItem('@driver_docs_prompt_seen');
        if (seen === 'true') return;
        if (!profile || profile.isApproved || profile.isRejected) return;
        setTimeout(() => {
          Alert.alert(
            t('driverDashboard.completeProfileTitle'),
            t('driverDashboard.completeProfileBody'),
            [
              { text: t('driverDashboard.later'),      style: 'cancel', onPress: () => AsyncStorage.setItem('@driver_docs_prompt_seen', 'true') },
              { text: t('driverDashboard.uploadNow'), onPress: () => { AsyncStorage.setItem('@driver_docs_prompt_seen', 'true'); navigation.navigate('DriverDocuments'); } },
            ],
            { cancelable: false }
          );
        }, 600);
      } catch {}
    };
    if (!loading && profile) showDocPrompt();
  }, [loading, profile]);

  useEffect(() => {
    const handleReq = (data) => {
      const currentRoute = navigation.getState()?.routes?.slice(-1)[0]?.name;
      if (currentRoute === 'IncomingRideQueue') return;
      navigation.navigate('IncomingRideQueue', { initialRequest: data });
    };

    const handleCanc = (data) => {
      const currentRoute = navigation.getState()?.routes?.slice(-1)[0]?.name;
      if (currentRoute !== 'IncomingRideQueue') {
        try { navigation.goBack(); } catch {}
      }
    };

    socketService.connect()
      .then(() => {
        socketService.on('ride:new_request', handleReq);
        socketService.on('ride:cancelled',   handleCanc);
      })
      .catch((err) => {
        console.warn('[Dashboard] socket connect:', err?.message);
        socketService.on('ride:new_request', handleReq);
        socketService.on('ride:cancelled',   handleCanc);
      });

    return () => {
      socketService.off('ride:new_request', handleReq);
      socketService.off('ride:cancelled',   handleCanc);
    };
  }, [navigation]);

  // ONE GPS watcher while online (the shared service): keeps the position fresh (nearby lists need a fix under 90 s old)
  // and is released when the screen goes or the person goes offline. No watcher runs while offline.
  useEffect(() => {
    if (!isOnline) return undefined;
    liveLocation.acquire('dashboard', 'DRIVER');
    return () => liveLocation.release('dashboard');
  }, [isOnline]);

  // The server (or another device) withdrew consent: show offline and send them to the consent screen.
  useEffect(() => liveLocation.subscribe(({ status }) => {
    if (status === 'consent_required') { setIsOnline(false); markOffline(user?.id); }
  }), [user?.id]);

  // "Online since 2:10 pm": read whenever they are online (it is written when they switch on).
  useEffect(() => {
    if (!isOnline) { setOnlineSince(null); return undefined; }
    let alive = true;
    readOnlineSince(user?.id).then((ts) => { if (alive) setOnlineSince(ts); });
    return () => { alive = false; };
  }, [isOnline, user?.id]);

  // Just signed up with Google in this app: open the documents screen once, straight after the application started.
  const openedDocs = useRef(false);
  useEffect(() => {
    if (loading || openedDocs.current) return;
    openedDocs.current = true;
    takeOpenDocuments().then(async (role) => {
      if (!role) return;
      try { await AsyncStorage.setItem('@driver_docs_prompt_seen', 'true'); } catch {}   // no second "complete your profile" pop-up
      navigation.navigate('DriverDocuments');
    });
  }, [loading, navigation]);

  const toggleOnline = async () => {
    if (isRejected) {
      Alert.alert(t('driverDashboard.applicationNotApprovedTitle'), profile?.rejectionReason ? t('driverDashboard.applicationRejectedReason', { reason: profile.rejectionReason }) : t('driverDashboard.applicationNotApprovedBody'));
      return;
    }
    if (maintenance.isOn && !isOnline) {
      const endsMsg = maintenance.endsAt ? `\n\nExpected back: ${new Date(maintenance.endsAt).toLocaleString('en-NG')}` : '';
      Alert.alert(t('driverDashboard.platformUnderMaintenanceTitle'), t('driverDashboard.cannotGoOnlineMaintenance') + endsMsg);
      return;
    }
    if (!profile?.isApproved) {
      Alert.alert(t('driverDashboard.pendingApprovalTitle'), t('driverDashboard.underReviewBody'), [
        { text: t('driverDashboard.later'),            style: 'cancel' },
        { text: t('driverDashboard.uploadDocuments'), onPress: () => navigation.navigate('DriverDocuments') },
      ]);
      return;
    }
    setToggling(true);
    try {
      const next = !isOnline;
      if (next) {
        let coords;
        try { coords = await getRealLocation(); }
        catch (e) { Alert.alert(t('driverDashboard.locationRequiredTitle'), e.message); return; }
        socketService.setRole('DRIVER');
        await driverAPI.updateStatus({ isOnline: true, currentLat: coords.lat, currentLng: coords.lng });
        socketService.goOnline({ latitude: coords.lat, longitude: coords.lng });
        await markOnlineNow(user?.id);
      } else {
        await driverAPI.updateStatus({ isOnline: false });
        socketService.goOffline();
        await markOffline(user?.id);
      }
      setIsOnline(next);
      fetchData(true);
    } catch (err) {
      if (isConsentRequiredError(err)) { navigation.navigate('LocationSharing'); return; }   // agree to location sharing first
      Alert.alert(t('driverDashboard.errorTitle'), err?.response?.data?.message ?? t('driverDashboard.failedToUpdateStatus'));
    } finally {
      setToggling(false);
    }
  };

  const goToEarnings  = () => navigation.getParent()?.navigate('EarningsTab', { screen: 'EarningsHome' });
  const goToTopUp     = () => navigation.getParent()?.navigate('EarningsTab', { screen: 'WalletTopUp' });
  const goToWithdraw  = () => navigation.getParent()?.navigate('EarningsTab', { screen: 'Withdrawal' });
  const goToProfile   = () => navigation.getParent()?.navigate('ProfileTab');
  const goToDocuments = () => navigation.navigate('DriverDocuments');
  // ── History now navigates within DashboardStack ──────────────────────────
  const goToHistory   = () => navigation.navigate('DriverHistory');

  // Requests waiting for this driver: same calls as the full queue screen (Accept / Decline / See all).
  const requests = useIncomingRequests({
    kind: 'ride',
    enabled: isOnline && isApproved,
    navigation,
    fetchNearby: driverAPI.getNearbyRequests,
    newEvent: 'ride:new_request',
    cancelEvent: 'ride:cancelled',
    accept: rideAPI.acceptRide,
    decline: rideAPI.declineRide,
    activeScreen: { name: 'ActiveRide', params: (id) => ({ rideId: id }) },
    goTopUp: goToTopUp,
    strings: {
      topUpTitle: t('incomingRideQueue.topUpRequiredTitle'), dismiss: t('incomingRideQueue.dismiss'), topUp: t('incomingRideQueue.topUp'),
      couldNotAccept: t('incomingRideQueue.couldNotAcceptTitle'), unavailable: t('incomingRideQueue.thisRideMayNoLongerBeAvailable'),
    },
  });

  const inputBg     = darkMode ? 'rgba(255,255,255,0.07)' : '#F2F2F7';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)';

  // Everything that must stay visible near the top: the checklist, the rejected / pending fallbacks, fleet standing, location sharing.
  const banners = (
    <>
      {/* Road to online replaces the two banners below once the profile is known; they stay as the offline fallback. */}
      {!loading && <RoadCardHost role="DRIVER" profile={profile} known={profileKnown} theme={theme} navigation={navigation} />}

      {!profileKnown && isRejected && !loading && (
        <TouchableOpacity style={[s.alertBanner, { backgroundColor: '#E0555510', borderColor: '#E05555' }]} onPress={goToDocuments} activeOpacity={0.85}>
          <Ionicons name="cloud-upload-outline" size={18} color="#E05555" />
          <View style={{ flex: 1 }}>
            <Text style={[s.alertTitle, { color: '#E05555' }]}>{t('driverDashboard.applicationRejectedTitle')}</Text>
            <Text style={[s.alertSub, { color: theme.hint }]}>{profile?.rejectionReason ? t('driverDashboard.reasonPrefix', { reason: profile.rejectionReason }) : t('driverDashboard.uploadUpdatedDocs')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color="#E05555" />
        </TouchableOpacity>
      )}

      {!profileKnown && !isApproved && !isRejected && !loading && (
        <TouchableOpacity style={[s.alertBanner, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={goToDocuments} activeOpacity={0.85}>
          <Ionicons name="cloud-upload-outline" size={18} color={theme.hint} />
          <View style={{ flex: 1 }}>
            <Text style={[s.alertTitle, { color: theme.foreground }]}>{t('driverDashboard.uploadDocumentsTitle')}</Text>
            <Text style={[s.alertSub, { color: theme.hint }]}>{t('driverDashboard.uploadToGetStarted')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={theme.hint} />
        </TouchableOpacity>
      )}

      {/* Fleet standing: only for fleet drivers who are blocked or have a document about to expire */}
      {isApproved && <DispatchStatusBanner role="DRIVER" theme={theme} onPress={() => navigation.navigate('DispatchStatus')} />}
      {isApproved && <LocationSharingRow role="DRIVER" theme={theme} onPress={() => navigation.navigate('LocationSharing')} />}
    </>
  );

  const activeJob = activeRide ? (
    <ActiveRideBanner ride={activeRide} role="DRIVER" theme={theme} onPress={() => navigation.navigate('ActiveRide', { rideId: activeRide.id })} />
  ) : null;

  const extras = (
    <>
      {profile?.vehicleMake && (
        <TouchableOpacity style={[s.rowCard, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={goToDocuments} activeOpacity={0.8}>
          <View style={[s.rowIcon, { backgroundColor: theme.accent + '18' }]}><Ionicons name="car-sport-outline" size={22} color={theme.accent} /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.rowCardTitle, { color: theme.foreground }]}>{profile.vehicleColor} {profile.vehicleMake} {profile.vehicleModel}</Text>
            <Text style={[s.rowCardSub, { color: theme.accent }]}>{profile.vehiclePlate}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.hint} />
        </TouchableOpacity>
      )}
      {floorPriceActive && !loading && (
        <TouchableOpacity style={[s.rowCard, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={() => navigation.navigate('FloorPrice')} activeOpacity={0.8}>
          <View style={[s.rowIcon, { backgroundColor: PURPLE + '18' }]}><Ionicons name="pricetag-outline" size={22} color={PURPLE} /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.rowCardTitle, { color: theme.foreground }]}>{t('driverDashboard.floorPriceActive')}</Text>
            <Text style={[s.rowCardSub, { color: PURPLE }]}>{t('driverDashboard.minPerRide', { amount: formatMoney(activeFloorAmount) })}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.hint} />
        </TouchableOpacity>
      )}
    </>
  );

  const quickLinks = [
    { key: 'history',   icon: 'time-outline',          label: t('driverDashboard.actionRideHistory'), onPress: goToHistory },
    { key: 'floor',     icon: 'pricetag-outline',      label: t('driverDashboard.actionFloorPrice'),  onPress: () => navigation.navigate('FloorPrice'), color: PURPLE, badge: floorPriceActive ? formatMoney(activeFloorAmount) : null },
    { key: 'docs',      icon: 'document-text-outline', label: t('driverDashboard.actionDocuments'),   onPress: goToDocuments, color: '#4E8DBD' },
    { key: 'support',   icon: 'help-buoy-outline',     label: t('driverDashboard.actionSupport'),     onPress: () => navigation.navigate('Support') },
  ];

  return (
    <EarnerHomeLayout
      role={ROLE_DRIVER} navigation={navigation} user={user} theme={theme} darkMode={darkMode} insets={insets}
      loading={loading} refreshing={refreshing} onRefresh={onRefresh}
      isApproved={isApproved}
      badge={isRejected ? <RejectedBadge /> : isApproved ? <VerifiedBadge theme={theme} /> : <PendingBadge theme={theme} />}
      isOnline={isOnline} toggling={toggling} onToggle={toggleOnline}
      maintenance={maintenance}
      today={summarizeToday(todayData, ROLE_DRIVER)} walletBalance={walletBalance} onlineSince={onlineSince}
      stats={{
        rating: profile?.rating ?? stats?.rating,
        completed: stats?.completedRides ?? profile?.totalRides ?? 0,
        rate: driverStats?.acceptanceRate,
      }}
      requests={requests} requestsEnabled={isOnline && isApproved}
      banners={banners} activeJob={activeJob} extras={extras} quickLinks={quickLinks}
      countryCenter={countryCenter}
      onSeeAll={() => navigation.navigate('IncomingRideQueue')}
      onViewEarnings={goToEarnings} onTopUp={goToTopUp} onWithdraw={goToWithdraw}
      onProfile={goToProfile} onBell={() => navigation.navigate('Notifications')}
    />
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  alertBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 14 },
  alertTitle:  { fontSize: 13, fontWeight: '800', marginBottom: 2 },
  alertSub:    { fontSize: 11, lineHeight: 17 },
  rowCard:      { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
  rowIcon:      { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  rowCardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  rowCardSub:   { fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
});
