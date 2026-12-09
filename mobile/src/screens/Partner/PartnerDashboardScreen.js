// mobile/src/screens/Partner/PartnerDashboardScreen.js
// Courier Home. The layout is the shared EarnerHomeLayout (also used by the driver home); this screen owns the COURIER data and
// rules: profile and approval, going online, the live delivery request events, the active delivery, maintenance, document prompt.
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { Ionicons }                            from '@expo/vector-icons';
import { useSafeAreaInsets }                   from 'react-native-safe-area-context';
import * as Location                           from '../../shims/Location';
import { useCountryCenter }                    from '../../utils/countryGeo';
import { useAuth }                             from '../../context/AuthContext';
import { useTheme }                            from '../../context/ThemeContext';
import { useCurrency }                         from '../../context/CurrencyContext';
import { useTranslation }                      from 'react-i18next';
import { partnerAPI, userAPI, walletAPI, deliveryAPI } from '../../services/api';
import DispatchStatusBanner from '../../components/DispatchStatusBanner';
import RoadCardHost from '../../components/earn/RoadCardHost';
import socketService                           from '../../services/socket';
import liveLocation                            from '../../services/liveLocation';
import LocationSharingRow                      from '../../components/LocationSharingRow';
import { isConsentRequiredError }              from '../../services/locationConsent';
import ActiveDeliveryBanner                    from '../../components/ActiveDeliveryBanner';
import { checkMaintenance }                    from '../../utils/maintenanceCheck';
import AsyncStorage                            from '@react-native-async-storage/async-storage';
import EarnerHomeLayout                        from '../../components/home/EarnerHomeLayout';
import useIncomingRequests                     from '../../components/home/useIncomingRequests';
import { summarizeToday, ROLE_COURIER }        from '../../utils/earnerHome';
import { markOnlineNow, markOffline, readOnlineSince } from '../../services/onlineSince';
import { takeOpenDocuments }                   from '../../services/earnerSignup';
import { BikeIcon, CarIcon }                   from '../../components/PartnerIcons';

const CA     = '#34D399';
const PURPLE = '#A78BFA';

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const getRealLocation = async () => {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    const i18n = require('../../i18n').default;
    throw new Error(i18n.t('partnerDashboard.locationPermissionDenied'));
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
  <View style={[vb.wrap, { backgroundColor: CA, borderColor: theme.border }]}>
    <Ionicons name="shield-checkmark" size={11} color="#080C18" />
    <Text style={vb.txt}>{t('partnerDashboard.verifiedCourier')}</Text>
  </View>
  );
};
const vb = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  txt:  { fontSize: 9, fontWeight: '900', color: '#080C18', letterSpacing: 1.5 },
});

const PendingBadge = ({ theme }) => {
  const { t } = useTranslation();
  return (
  <View style={[pb.wrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
    <Ionicons name="time-outline" size={11} color={theme.hint} />
    <Text style={[pb.txt, { color: theme.hint }]}>{t('partnerDashboard.pendingApproval')}</Text>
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
    <Text style={[rb.txt, { color: '#E05555' }]}>{t('partnerDashboard.applicationRejected')}</Text>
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
export default function PartnerDashboardScreen({ navigation }) {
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
  const [partnerStats,      setPartnerStats]      = useState(null);   // GET /partners/stats: the completion rate
  const [walletBalance,     setWalletBalance]     = useState(null);
  const [todayData,         setTodayData]         = useState(null);   // GET /partners/earnings?period=today (fleet deliveries need the rows)
  const [onlineSince,       setOnlineSince]       = useState(null);   // when THIS phone last switched them online
  const [loading,           setLoading]           = useState(true);
  const [refreshing,        setRefreshing]        = useState(false);
  const [activeDelivery,    setActiveDelivery]    = useState(null);
  const [floorPriceActive,  setFloorPriceActive]  = useState(false);
  const [activeFloorAmount, setActiveFloorAmount] = useState(0);
  const [maintenance,       setMaintenance]       = useState({
    isOn: false, isScheduled: false, message: '', endsAt: null, startsAt: null,
  });

  // Until GPS answers the map shows the person's own country (see CompactMap); Home never prompts for location.
  const countryCenter = useCountryCenter();

  const isApproved     = profile?.isApproved ?? false;
  const isRejected     = profile?.isRejected ?? false;

  const fetchData = useCallback(async (isPullRefresh = false) => {
    try {
      const [profileRes, statsRes, walletRes, earningsRes, activeDelRes, partnerStatsRes] = await Promise.allSettled([
        partnerAPI.getProfile(),
        userAPI.getStats(),
        walletAPI.getWallet(),
        partnerAPI.getEarnings({ period: 'today' }),
        deliveryAPI.getActiveDelivery(),
        partnerAPI.getStats(),
      ]);

      if (profileRes.status === 'rejected') {
        const er = profileRes.reason;
        if (er?.statusCode === 404 || er?.status === 404 || er?.response?.status === 404 || /not found/i.test(er?.message || '')) { setProfile(null); setProfileKnown(true); }
      }
      if (profileRes.status === 'fulfilled') {
        const p = profileRes.value?.data?.profile ?? profileRes.value?.data;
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
      if (partnerStatsRes.status === 'fulfilled') setPartnerStats(partnerStatsRes.value?.data ?? null);
      if (activeDelRes.status === 'fulfilled') {
        const del = activeDelRes.value?.data?.delivery ?? null;
        setActiveDelivery(
          del && ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(del.status) ? del : null
        );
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
        const seen = await AsyncStorage.getItem('@partner_docs_prompt_seen');
        if (seen === 'true') return;
        if (!profile || profile.isApproved || profile.isRejected) return;
        setTimeout(() => {
          Alert.alert(
            t('partnerDashboard.completeProfileTitle'),
            t('partnerDashboard.completeProfileMsg'),
            [
              { text: t('partnerDashboard.later'),      style: 'cancel', onPress: () => AsyncStorage.setItem('@partner_docs_prompt_seen', 'true') },
              { text: t('partnerDashboard.uploadNow'), onPress: () => { AsyncStorage.setItem('@partner_docs_prompt_seen', 'true'); navigation.navigate('PartnerDocuments'); } },
            ],
            { cancelable: false }
          );
        }, 600);
      } catch {}
    };
    if (!loading && profile) showDocPrompt();
  }, [loading, profile]);

  useEffect(() => {
    const handleIncomingDelivery = (data) => {
      const currentRoute = navigation.getState()?.routes?.slice(-1)[0]?.name;
      if (currentRoute === 'IncomingDeliveryQueue') return;
      navigation.navigate('IncomingDeliveryQueue', { initialRequest: data });
    };
    const handleCancelled = () => {
      const currentRoute = navigation.getState()?.routes?.slice(-1)[0]?.name;
      if (currentRoute !== 'IncomingDeliveryQueue') {
        try { navigation.goBack(); } catch {}
      }
    };

    socketService.on('delivery:incoming_request', handleIncomingDelivery);
    socketService.on('delivery:cancelled',        handleCancelled);

    socketService.setRole('DELIVERY_PARTNER');
    socketService.connect()
      .then(async () => {
        if (isOnline) {
          try {
            const coords = await getRealLocation();
            socketService.goOnline({ latitude: coords.lat, longitude: coords.lng });
          } catch {
            // Do NOT call goOnline with empty coords
          }
        }
      })
      .catch((err) => console.warn('[PartnerDashboard] socket connect:', err?.message));

    return () => {
      socketService.off('delivery:incoming_request', handleIncomingDelivery);
      socketService.off('delivery:cancelled',        handleCancelled);
    };
  }, [navigation, isOnline]);

  // ONE GPS watcher while online (the shared service): keeps the position fresh (nearby lists need a fix under 90 s old)
  // and is released when the screen goes or the person goes offline. No watcher runs while offline.
  useEffect(() => {
    if (!isOnline) return undefined;
    liveLocation.acquire('dashboard', 'DELIVERY_PARTNER');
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
      try { await AsyncStorage.setItem('@partner_docs_prompt_seen', 'true'); } catch {}   // no second "complete your profile" pop-up
      navigation.navigate('PartnerDocuments');
    });
  }, [loading, navigation]);

  const toggleOnline = async () => {
    if (isRejected) {
      Alert.alert(
        t('partnerDashboard.applicationNotApproved'),
        profile?.rejectionReason
          ? t('partnerDashboard.applicationRejectedReason', { reason: profile.rejectionReason })
          : t('partnerDashboard.applicationNotApprovedMsg'),
      );
      return;
    }
    if (maintenance.isOn && !isOnline) {
      const endsStr = maintenance.endsAt
        ? t('partnerDashboard.maintenanceEnds', { time: new Date(maintenance.endsAt).toLocaleString('en-NG') })
        : '';
      Alert.alert(t('partnerDashboard.platformMaintenanceTitle'), t('partnerDashboard.platformMaintenanceMsg') + endsStr);
      return;
    }
    if (!profile?.isApproved) {
      Alert.alert(
        t('partnerDashboard.pendingApprovalTitle'),
        t('partnerDashboard.pendingApprovalMsg'),
        [
          { text: t('partnerDashboard.later'),            style: 'cancel' },
          { text: t('partnerDashboard.uploadDocuments'), onPress: () => navigation.navigate('PartnerDocuments') },
        ]
      );
      return;
    }
    setToggling(true);
    try {
      const next = !isOnline;
      if (next) {
        let coords;
        try { coords = await getRealLocation(); }
        catch (e) { Alert.alert(t('partnerDashboard.locationRequired'), e.message); return; }
        socketService.setRole('DELIVERY_PARTNER');
        await partnerAPI.updateStatus({ isOnline: true, currentLat: coords.lat, currentLng: coords.lng });
        socketService.goOnline({ latitude: coords.lat, longitude: coords.lng });
        await markOnlineNow(user?.id);
      } else {
        await partnerAPI.updateStatus({ isOnline: false });
        socketService.goOffline();
        await markOffline(user?.id);
      }
      setIsOnline(next);
      fetchData(true);
    } catch (err) {
      if (isConsentRequiredError(err)) { navigation.navigate('LocationSharing'); return; }   // agree to location sharing first
      Alert.alert(t('common.error'), err?.response?.data?.message ?? t('partnerDashboard.updateStatusFailed'));
    } finally {
      setToggling(false);
    }
  };

  const goToEarnings  = () => navigation.getParent()?.navigate('EarningsTab');
  const goToTopUp     = () => navigation.getParent()?.navigate('EarningsTab', { screen: 'WalletTopUp',  initial: false });
  const goToWithdraw  = () => navigation.getParent()?.navigate('EarningsTab', { screen: 'Withdrawal',   initial: false });
  const goToProfile   = () => navigation.getParent()?.navigate('ProfileTab');
  const goToDocuments = () => navigation.navigate('PartnerDocuments');
  // ── History now navigates within DashboardStack ──────────────────────────
  const goToHistory   = () => navigation.navigate('PartnerHistory');

  // Deliveries waiting for this courier: same calls as the full queue screen (Accept / Decline / See all).
  const requests = useIncomingRequests({
    kind: 'delivery',
    enabled: isOnline && isApproved,
    navigation,
    fetchNearby: partnerAPI.getNearbyRequests,
    newEvent: 'delivery:incoming_request',
    cancelEvent: 'delivery:cancelled',
    accept: deliveryAPI.acceptDelivery,
    decline: null,
    activeScreen: { name: 'ActiveDelivery', params: (id) => ({ deliveryId: id }) },
    goTopUp: goToTopUp,
    strings: {
      topUpTitle: t('incomingDeliveryQueue.topUpRequiredTitle'), dismiss: t('incomingDeliveryQueue.dismiss'), topUp: t('incomingDeliveryQueue.topUp'),
      couldNotAccept: t('incomingDeliveryQueue.couldNotAccept'), unavailable: t('incomingDeliveryQueue.deliveryUnavailable'),
    },
  });

  const inputBg     = darkMode ? 'rgba(255,255,255,0.07)' : '#F2F2F7';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)';

  const banners = (
    <>
      {/* Road to online replaces the two banners below once the profile is known; they stay as the offline fallback. */}
      {!loading && <RoadCardHost role="DELIVERY_PARTNER" profile={profile} known={profileKnown} theme={theme} navigation={navigation} />}

      {!profileKnown && isRejected && !loading && (
        <TouchableOpacity style={[s.alertBanner, { backgroundColor: '#E0555510', borderColor: '#E05555' }]} onPress={goToDocuments} activeOpacity={0.85}>
          <Ionicons name="cloud-upload-outline" size={18} color="#E05555" />
          <View style={{ flex: 1 }}>
            <Text style={[s.alertTitle, { color: '#E05555' }]}>{t('partnerDashboard.applicationRejected')}</Text>
            <Text style={[s.alertSub, { color: theme.hint }]}>{profile?.rejectionReason ? t('partnerDashboard.reasonPrefix', { reason: profile.rejectionReason }) : t('partnerDashboard.uploadUpdatedDocs')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color="#E05555" />
        </TouchableOpacity>
      )}

      {!profileKnown && !isApproved && !isRejected && !loading && (
        <TouchableOpacity style={[s.alertBanner, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={goToDocuments} activeOpacity={0.85}>
          <Ionicons name="cloud-upload-outline" size={18} color={theme.hint} />
          <View style={{ flex: 1 }}>
            <Text style={[s.alertTitle, { color: theme.foreground }]}>{t('partnerDashboard.uploadDocuments')}</Text>
            <Text style={[s.alertSub, { color: theme.hint }]}>{t('partnerDashboard.uploadIdVehicle')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={theme.hint} />
        </TouchableOpacity>
      )}

      {/* Fleet standing: only for fleet couriers who are blocked or have a document about to expire */}
      {isApproved && <DispatchStatusBanner role="DELIVERY_PARTNER" theme={theme} onPress={() => navigation.navigate('DispatchStatus')} />}
      {isApproved && <LocationSharingRow role="DELIVERY_PARTNER" theme={theme} onPress={() => navigation.navigate('LocationSharing')} />}
    </>
  );

  const activeJob = activeDelivery ? (
    <ActiveDeliveryBanner delivery={activeDelivery} role="DELIVERY_PARTNER" theme={theme} onPress={() => navigation.navigate('ActiveDelivery', { deliveryId: activeDelivery.id })} />
  ) : null;

  const extras = (
    <>
      {profile?.vehicleType && (
        <TouchableOpacity style={[s.rowCard, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={goToDocuments} activeOpacity={0.8}>
          <View style={[s.rowIcon, { backgroundColor: CA + '18' }]}>
            {(profile.vehicleType === 'BIKE' || profile.vehicleType === 'MOTORCYCLE') ? <BikeIcon size={40} /> : <CarIcon size={40} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.rowCardTitle, { color: theme.foreground }]}>{profile.vehicleType}</Text>
            {profile.vehiclePlate && <Text style={[s.rowCardSub, { color: CA }]}>{profile.vehiclePlate}</Text>}
          </View>
          <View style={[s.vehicleStatusBadge, { backgroundColor: isApproved ? CA + '20' : '#FFB80020' }]}>
            <Text style={[s.vehicleStatusTxt, { color: isApproved ? CA : '#FFB800' }]}>{isApproved ? t('partnerDashboard.approved') : t('partnerDashboard.pending')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.hint} />
        </TouchableOpacity>
      )}
      {floorPriceActive && !loading && (
        <TouchableOpacity style={[s.rowCard, { backgroundColor: inputBg, borderColor: inputBorder }]} onPress={() => navigation.navigate('FloorPrice')} activeOpacity={0.8}>
          <View style={[s.rowIcon, { backgroundColor: PURPLE + '18' }]}><Ionicons name="pricetag-outline" size={22} color={PURPLE} /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.rowCardTitle, { color: theme.foreground }]}>{t('partnerDashboard.floorPriceActive')}</Text>
            <Text style={[s.rowCardSub, { color: PURPLE }]}>{t('partnerDashboard.minPerDelivery', { amount: formatMoney(activeFloorAmount) })}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.hint} />
        </TouchableOpacity>
      )}
    </>
  );

  const quickLinks = [
    { key: 'history', icon: 'time-outline',          label: t('partnerDashboard.qaDeliveryHistory'), onPress: goToHistory },
    { key: 'floor',   icon: 'pricetag-outline',      label: t('partnerDashboard.qaFloorPrice'),      onPress: () => navigation.navigate('FloorPrice'), color: PURPLE, badge: floorPriceActive ? formatMoney(activeFloorAmount) : null },
    { key: 'docs',    icon: 'document-text-outline', label: t('partnerDashboard.qaDocuments'),       onPress: goToDocuments, color: '#4E8DBD' },
    { key: 'support', icon: 'help-buoy-outline',     label: t('partnerDashboard.qaSupport'),         onPress: () => navigation.navigate('Support') },
  ];

  return (
    <EarnerHomeLayout
      role={ROLE_COURIER} navigation={navigation} user={user} theme={theme} darkMode={darkMode} insets={insets}
      loading={loading} refreshing={refreshing} onRefresh={onRefresh}
      isApproved={isApproved}
      badge={isRejected ? <RejectedBadge /> : isApproved ? <VerifiedBadge theme={theme} /> : <PendingBadge theme={theme} />}
      isOnline={isOnline} toggling={toggling} onToggle={toggleOnline}
      maintenance={maintenance}
      today={summarizeToday(todayData, ROLE_COURIER)} walletBalance={walletBalance} onlineSince={onlineSince}
      stats={{
        rating: profile?.rating ?? stats?.rating,
        completed: stats?.completedDeliveries ?? profile?.totalDeliveries ?? 0,
        rate: partnerStats?.completionRate,
      }}
      requests={requests} requestsEnabled={isOnline && isApproved}
      banners={banners} activeJob={activeJob} extras={extras} quickLinks={quickLinks}
      countryCenter={countryCenter}
      onSeeAll={() => navigation.navigate('IncomingDeliveryQueue')}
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
  vehicleStatusBadge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  vehicleStatusTxt:   { fontSize: 10, fontWeight: '800' },
});
