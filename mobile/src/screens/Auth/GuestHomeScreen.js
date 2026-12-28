// mobile/src/screens/Auth/GuestHomeScreen.js
//
// The customer app's front door for signed-out visitors. One screen that shows everything Runserv does:
// Rides, Parcels, Tag along, Travel and Tours, and Company accounts. Visitors can still PLAY first ("Plan a ride" opens the
// Boarding Pass preview), see real upcoming trips (public list, no sign-in), then create an account when they are ready.
// Nothing here needs an account, location permission or map tiles. If the trips list cannot load, that section is simply hidden.
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Dimensions, StatusBar, Linking, Image, Animated, Easing } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { BRAND } from '../../theme/theme';
import { publicAPI } from '../../services/api';
import { loadTripDraft, markPreviewSeen } from '../../services/tripDraft';
import PoweredBy from '../../components/PoweredBy';

const { width: W } = Dimensions.get('window');
const PAD = 20;
const CARD_W = W - PAD * 2;
const LOGO_DARK = require('../../../assets/runserv_light.png');
const LOGO_LIGHT = require('../../../assets/runserv_dark.png');

const dayText = (iso) => { try { return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }); } catch { return ''; } };
const naira = (n, c = 'NGN') => `${c === 'NGN' ? '₦' : `${c} `}${Number(n || 0).toLocaleString()}`;

export default function GuestHomeScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(null);
  const [trips, setTrips] = useState([]);
  const [slide, setSlide] = useState(0);
  const scroller = useRef(null);
  const touching = useRef(false);
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    loadTripDraft().then((d) => { if (alive && d) setDraft(d); }).catch(() => {});
    publicAPI.travelEvents().then((r) => { if (alive) setTrips((r?.data?.events || []).slice(0, 8)); }).catch(() => {});
    Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])).start();
    return () => { alive = false; };
  }, [pulse]);

  const leaveTo = useCallback(async (screen, params) => { await markPreviewSeen(); navigation.navigate(screen, params); }, [navigation]);

  const features = [
    { k: 'ride', icon: 'car-sport', colors: ['#01152B', '#0A4F8F', '#0092F5'], title: t('guestHome.rideTitle', { defaultValue: 'Rides in minutes' }), body: t('guestHome.rideBody', { defaultValue: 'Keke, Okada, car or van. See the price before you book and follow your trip live.' }), cta: t('guestHome.rideCta', { defaultValue: 'Plan a ride' }), go: () => leaveTo('TripPreview') },
    { k: 'parcel', icon: 'cube', colors: ['#2A1B00', '#8A5A00', '#FFC21A'], title: t('guestHome.parcelTitle', { defaultValue: 'Send a parcel' }), body: t('guestHome.parcelBody', { defaultValue: 'Bikes, tricycles and cargo vans. A handover code protects every delivery.' }), cta: t('guestHome.parcelCta', { defaultValue: 'Create account to send' }), go: () => leaveTo('Register') },
    { k: 'tag', icon: 'people', colors: ['#022B2B', '#067A6B', '#3DD68C'], title: t('guestHome.tagTitle', { defaultValue: 'Tag along' }), body: t('guestHome.tagBody', { defaultValue: 'Going the same way? Share a car that is already making the trip and split the cost. Payment is held until you arrive.' }), cta: t('guestHome.tagCta', { defaultValue: 'Find a seat' }), go: () => leaveTo('Register') },
    { k: 'travel', icon: 'airplane', colors: ['#2B0A3D', '#6A2BA8', '#C77DFF'], title: t('guestHome.travelTitle', { defaultValue: 'Travel and tours' }), body: t('guestHome.travelBody', { defaultValue: 'Weekend trips, festivals and holidays abroad. Pay small small and your money is held safely until the trip happens.' }), cta: t('guestHome.travelCta', { defaultValue: 'Join a trip' }), go: () => leaveTo('Register') },
    { k: 'company', icon: 'business', colors: ['#0B1F3A', '#1D4E89', '#5BA3F5'], title: t('guestHome.companyTitle', { defaultValue: 'For your company' }), body: t('guestHome.companyBody', { defaultValue: 'Pay for staff rides, deliveries and trip seats from one company wallet.' }), cta: t('guestHome.companyCta', { defaultValue: 'Ask about company accounts' }), go: () => leaveTo('Register') },
  ];

  // auto-advance the feature carousel every 4.5 s, unless the visitor is touching it
  useEffect(() => {
    const id = setInterval(() => {
      if (touching.current) return;
      setSlide((c) => {
        const n = (c + 1) % features.length;
        scroller.current?.scrollTo({ x: n * (CARD_W + 12), animated: true });
        return n;
      });
    }, 4500);
    return () => clearInterval(id);
  }, [features.length]);

  const onScrollEnd = (e) => setSlide(Math.round(e.nativeEvent.contentOffset.x / (CARD_W + 12)));
  const logo = mode === 'dark' ? LOGO_DARK : LOGO_LIGHT;
  const orbScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });

  const steps = [
    ['person-add', t('guestHome.s1', { defaultValue: 'Create your account' }), t('guestHome.s1b', { defaultValue: 'Phone or email, about one minute.' })],
    ['wallet', t('guestHome.s2', { defaultValue: 'Top up your wallet' }), t('guestHome.s2b', { defaultValue: 'Pay for everything from one place.' })],
    ['sparkles', t('guestHome.s3', { defaultValue: 'Go' }), t('guestHome.s3b', { defaultValue: 'Ride, send, tag along or travel.' })],
  ];
  const trust = [
    ['lock-closed', t('guestHome.t1', { defaultValue: 'Payment held until it is done' })],
    ['navigate', t('guestHome.t2', { defaultValue: 'Live tracking on every trip' })],
    ['alert-circle', t('guestHome.t3', { defaultValue: 'SOS and 112 one tap away' })],
    ['shield-checkmark', t('guestHome.t4', { defaultValue: 'Approved partners only' })],
  ];

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}>
        {/* hero */}
        <LinearGradient colors={[BRAND.navy, '#06355F', '#0A6BC2']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, { paddingTop: insets.top + 12 }]}>
          <Animated.View style={[s.orb, { backgroundColor: BRAND.cyan, transform: [{ scale: orbScale }] }]} />
          <View style={[s.orb2, { backgroundColor: BRAND.keke }]} />
          <View style={s.topBar}>
            <Image source={LOGO_DARK} style={s.logo} resizeMode="contain" />
            <TouchableOpacity onPress={() => leaveTo('Login')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={s.signInPill}>
              <Text style={s.signInTxt}>{t('onboarding.signIn', { defaultValue: 'Sign In' })}</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.kicker}>{t('guestHome.kicker', { defaultValue: 'RIDES · PARCELS · TAG ALONG · TRAVEL' })}</Text>
          <Text style={s.h1}>{t('guestHome.h1', { defaultValue: 'Every way you move. One app.' })}</Text>
          <Text style={s.lead}>{t('guestHome.lead', { defaultValue: 'Get around town, send things, share a ride going your way, or book a trip with friends.' })}</Text>
          <View style={s.heroBtns}>
            <TouchableOpacity activeOpacity={0.9} onPress={() => leaveTo('Register')} style={[s.primary, { backgroundColor: '#fff' }]}>
              <Text style={[s.primaryTxt, { color: BRAND.navy }]}>{t('guestHome.create', { defaultValue: 'Create account' })}</Text>
              <Ionicons name="arrow-forward" size={18} color={BRAND.navy} />
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.9} onPress={() => leaveTo('TripPreview')} style={s.secondary}>
              <Text style={s.secondaryTxt}>{t('guestHome.tryRide', { defaultValue: 'Try a ride quote' })}</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>

        {draft ? (
          <TouchableOpacity activeOpacity={0.9} onPress={() => leaveTo('TripPreview')} style={[s.resume, { backgroundColor: theme.backgroundAlt, borderColor: theme.accent }]}>
            <Ionicons name="ticket" size={22} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.foreground, fontWeight: '800' }}>{t('guestHome.resume', { defaultValue: 'Your boarding pass is waiting' })}</Text>
              <Text style={{ color: theme.hint, fontSize: 12 }}>{t('guestHome.resumeSub', { defaultValue: 'Pick up where you left off.' })}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.hint} />
          </TouchableOpacity>
        ) : null}

        {/* feature carousel */}
        <Text style={[s.section, { color: theme.foreground }]}>{t('guestHome.whatCanYouDo', { defaultValue: 'What you can do' })}</Text>
        <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} snapToInterval={CARD_W + 12} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: PAD, gap: 12 }}
          onTouchStart={() => { touching.current = true; }} onTouchEnd={() => { setTimeout(() => { touching.current = false; }, 4000); }} onMomentumScrollEnd={onScrollEnd}>
          {features.map((f) => (
            <TouchableOpacity key={f.k} activeOpacity={0.92} onPress={f.go} accessibilityRole="button" accessibilityLabel={f.title}>
              <LinearGradient colors={f.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.feature, { width: CARD_W }]}>
                <View style={s.fIconWrap}><Ionicons name={f.icon} size={30} color="#fff" /></View>
                <Text style={s.fTitle}>{f.title}</Text>
                <Text style={s.fBody}>{f.body}</Text>
                <View style={s.fCta}><Text style={s.fCtaTxt}>{f.cta}</Text><Ionicons name="arrow-forward" size={16} color="#fff" /></View>
              </LinearGradient>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={s.dots}>
          {features.map((f, i) => <View key={f.k} style={[s.dot, { width: i === slide ? 22 : 7, backgroundColor: i === slide ? theme.accent : theme.border }]} />)}
        </View>

        {/* real upcoming trips */}
        {trips.length > 0 ? (
          <View>
            <View style={s.rowHead}>
              <Text style={[s.section, { color: theme.foreground, paddingHorizontal: 0, marginTop: 0 }]}>{t('guestHome.trips', { defaultValue: 'Trips you can join' })}</Text>
              <TouchableOpacity onPress={() => leaveTo('Register')}><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('guestHome.seeAll', { defaultValue: 'See all' })}</Text></TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: PAD, gap: 12 }}>
              {trips.map((e) => (
                <TouchableOpacity key={e.slug} activeOpacity={0.9} onPress={() => leaveTo('Register')} style={[s.trip, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                  {e.coverUrl ? <Image source={{ uri: e.coverUrl }} style={s.tripImg} /> : <LinearGradient colors={['#6A2BA8', '#0092F5']} style={s.tripImg} />}
                  <View style={{ padding: 12 }}>
                    <Text style={{ color: theme.foreground, fontWeight: '800' }} numberOfLines={1}>{e.title}</Text>
                    <Text style={{ color: theme.hint, fontSize: 12, marginTop: 2 }} numberOfLines={1}>{dayText(e.startAt)}{e.city ? ` · ${e.city}` : ''}</Text>
                    <Text style={{ color: theme.accent, fontWeight: '800', marginTop: 6 }}>{naira(e.price, e.currency)}</Text>
                    <Text style={{ color: e.seatsLeft > 0 ? theme.hint : '#c0392b', fontSize: 11, marginTop: 2 }}>{e.seatsLeft > 0 ? t('guestHome.seatsLeft', { defaultValue: '{{n}} seats left', n: e.seatsLeft }) : t('guestHome.full', { defaultValue: 'Fully booked' })}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* how it works */}
        <Text style={[s.section, { color: theme.foreground }]}>{t('guestHome.how', { defaultValue: 'Start in three steps' })}</Text>
        <View style={{ paddingHorizontal: PAD, gap: 10 }}>
          {steps.map(([ic, h, b], i) => (
            <View key={h} style={[s.step, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              <View style={[s.stepNo, { backgroundColor: theme.accent + '22' }]}><Ionicons name={ic} size={20} color={theme.accent} /></View>
              <View style={{ flex: 1 }}><Text style={{ color: theme.foreground, fontWeight: '800' }}>{i + 1}. {h}</Text><Text style={{ color: theme.hint, fontSize: 12.5 }}>{b}</Text></View>
            </View>
          ))}
        </View>

        {/* trust */}
        <View style={[s.trust, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
          {trust.map(([ic, tx]) => (
            <View key={tx} style={s.trustRow}><Ionicons name={ic} size={18} color={theme.accent} /><Text style={{ color: theme.foreground, flex: 1, fontSize: 13.5 }}>{tx}</Text></View>
          ))}
        </View>
        <PoweredBy />
      </ScrollView>

      <TouchableOpacity onPress={() => Linking.openURL('mailto:support@runserv.org').catch(() => {})} style={{ position: 'absolute', right: 14, bottom: insets.bottom + 78, backgroundColor: theme.backgroundAlt, borderColor: theme.border, borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 }}>
        <Text style={{ color: theme.foreground, fontWeight: '700', fontSize: 12 }}>{t('guestHome.help', { defaultValue: 'Need help?' })}</Text>
      </TouchableOpacity>
      {/* sticky bar */}
      <View style={[s.bar, { paddingBottom: insets.bottom + 12, backgroundColor: theme.background, borderTopColor: theme.border }]}>
        <TouchableOpacity activeOpacity={0.9} onPress={() => leaveTo('Register')} style={[s.barBtn, { backgroundColor: theme.accent }]}>
          <Text style={s.barTxt}>{t('guestHome.getStarted', { defaultValue: 'Get started' })}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => leaveTo('Login')} style={s.barGhost}>
          <Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('onboarding.signIn', { defaultValue: 'Sign In' })}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  hero: { paddingHorizontal: PAD, paddingBottom: 34, borderBottomLeftRadius: 34, borderBottomRightRadius: 34, overflow: 'hidden' },
  orb: { position: 'absolute', width: 260, height: 260, borderRadius: 130, right: -90, top: -60, opacity: 0.18 },
  orb2: { position: 'absolute', width: 120, height: 120, borderRadius: 60, left: -40, bottom: 20, opacity: 0.12 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 48, height: 34 },
  signInPill: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 7 },
  signInTxt: { color: '#fff', fontWeight: '700', fontSize: 13 },
  kicker: { color: BRAND.cyan, fontSize: 10.5, fontWeight: '800', letterSpacing: 2.4, marginTop: 28 },
  h1: { color: '#fff', fontSize: 36, fontWeight: '800', letterSpacing: -0.8, lineHeight: 41, marginTop: 8 },
  lead: { color: '#C9DCF7', fontSize: 15, lineHeight: 22, marginTop: 10 },
  heroBtns: { flexDirection: 'row', gap: 10, marginTop: 22, flexWrap: 'wrap' },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, height: 50, borderRadius: 14 },
  primaryTxt: { fontWeight: '800', fontSize: 15 },
  secondary: { height: 50, borderRadius: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  secondaryTxt: { color: '#fff', fontWeight: '700', fontSize: 14 },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: PAD, marginTop: 16, padding: 14, borderRadius: 16, borderWidth: 1.5 },
  section: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3, paddingHorizontal: PAD, marginTop: 26, marginBottom: 12 },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: PAD, marginTop: 26, marginBottom: 12 },
  feature: { borderRadius: 26, padding: 22, minHeight: 230, justifyContent: 'flex-end' },
  fIconWrap: { width: 54, height: 54, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center', marginBottom: 'auto' },
  fTitle: { color: '#fff', fontSize: 24, fontWeight: '800', letterSpacing: -0.4, marginTop: 18 },
  fBody: { color: 'rgba(255,255,255,0.88)', fontSize: 14, lineHeight: 20, marginTop: 6 },
  fCta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  fCtaTxt: { color: '#fff', fontWeight: '700', fontSize: 13 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 12 },
  dot: { height: 7, borderRadius: 3.5 },
  trip: { width: 200, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  tripImg: { width: '100%', height: 100 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  stepNo: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  trust: { marginHorizontal: PAD, marginTop: 20, padding: 16, borderRadius: 18, borderWidth: 1, gap: 12 },
  trustRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: PAD, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  barBtn: { flex: 1, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  barTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
  barGhost: { height: 50, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
});
