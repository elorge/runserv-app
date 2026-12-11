// mobile/src/components/LocationPickerSheet.js
//
// Pickup / drop-off picker used by NearbyDrivers and NearbyPartners (and their
// ConfirmSheets).  Replaces the two copy-pasted `LocationSearchSheet`s.
//
//   Search tab → type an address / landmark, or jump to the map
//   Map tab    → fixed centre pin, drag the map; confirm bar mirrors the one on the
//                RequestRide / RequestDelivery "place pin" mode
//
// Layout is delegated to <SheetModal>, so the Confirm button is always above the phone's
// navigation bar / home indicator, whatever the device.

import React, {
  useState, useEffect, useRef, useCallback, useMemo,
} from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList, Animated, ActivityIndicator,
  Alert, TextInput, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useTranslation } from 'react-i18next';
import SheetModal from './SheetModal';
import SmartMapView from './SmartMapView';
import { placesAPI } from '../services/api';
import { useCountryCenter, regionAround } from '../utils/countryGeo';

const BRAND = '#00C896';
const RED   = '#FF4D4D';

const PIN_H = 50; // 40 circle + 10 point — the TIP of the pin sits exactly on the map centre

const reverseGeocode = async (lat, lng) => {
  const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    const place = (await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }))?.[0];
    if (!place) return fallback;
    const parts = [place.name, place.street, place.district, place.city]
      .filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i)
      .slice(0, 3);
    return parts.length ? parts.join(', ') : fallback;
  } catch {
    return fallback;
  }
};

const newSessionToken = () =>
  'sess-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

export default function LocationPickerSheet({
  visible, type, onClose, onSelect, pickupCoords, theme, mapHint,
}) {
  const { t } = useTranslation();
  const countryCenter = useCountryCenter();

  const [query,         setQuery]         = useState('');
  const [results,       setResults]       = useState([]);
  const [loading,       setLoading]       = useState(false);
  const [tab,           setTab]           = useState('search'); // 'search' | 'map'
  const [mapCenter,     setMapCenter]     = useState(null);
  const [liveAddress,   setLiveAddress]   = useState('');
  const [resolvingAddr, setResolvingAddr] = useState(false);

  const searchTimer     = useRef(null);
  const geocodeTimer    = useRef(null);
  const sessionTokenRef = useRef(newSessionToken());
  const pinBounce       = useRef(new Animated.Value(0)).current;

  const isPickup = type !== 'dropoff';
  const accent   = isPickup ? BRAND : RED;
  const onAccent = isPickup ? '#03241B' : '#FFFFFF';
  const title    = isPickup ? 'Set Pickup' : 'Set Drop-off';
  const capsLbl  = isPickup ? 'PICKUP LOCATION' : 'DROP-OFF LOCATION';

  const initialRegion = useMemo(() => {
    if (pickupCoords) {
      return { latitude: pickupCoords.lat, longitude: pickupCoords.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 };
    }
    return regionAround(countryCenter, 0.05);
  }, [pickupCoords, countryCenter]);

  // fresh state every time the sheet opens
  useEffect(() => {
    if (!visible) return;
    setQuery(''); setResults([]); setLoading(false); setTab('search');
    setMapCenter(null); setLiveAddress(''); setResolvingAddr(false);
    sessionTokenRef.current = newSessionToken();
  }, [visible]);

  useEffect(() => () => { clearTimeout(searchTimer.current); clearTimeout(geocodeTimer.current); }, []);

  // seed the centre pin + resolve its address whenever the Map tab opens
  useEffect(() => {
    if (!visible || tab !== 'map') return;
    const c = { lat: initialRegion.latitude, lng: initialRegion.longitude };
    let alive = true;
    setMapCenter(c);
    setResolvingAddr(true); setLiveAddress(t('nearbyDrivers.locating'));
    reverseGeocode(c.lat, c.lng).then((addr) => {
      if (!alive) return;
      setLiveAddress(addr); setResolvingAddr(false);
    });
    return () => { alive = false; };
  }, [visible, tab]);

  const search = (text) => {
    setQuery(text);
    clearTimeout(searchTimer.current);
    if (text.length < 3) { setResults([]); setLoading(false); return; }
    setLoading(true);
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await placesAPI.autocomplete({
          input: text,
          sessionToken: sessionTokenRef.current,
          lat: pickupCoords?.lat,
          lng: pickupCoords?.lng,
        });
        const suggestions = res?.data?.suggestions ?? [];
        setResults(suggestions.map((sug) => ({
          id:          sug.placeId,
          placeId:     sug.placeId,
          description: sug.description,
          main:        sug.mainText,
          secondary:   sug.secondaryText,
          provider:    sug.provider, // 'google' | 'photon'
          lat:         sug.lat,      // only present when provider === 'photon'
          lng:         sug.lng,
        })));
      } catch { setResults([]); }
      finally { setLoading(false); }
    }, 400);
  };

  const onRegionChange = useCallback((region) => {
    setMapCenter({ lat: region.latitude, lng: region.longitude });
    setResolvingAddr(true); setLiveAddress(t('nearbyDrivers.locating'));
    Animated.spring(pinBounce, { toValue: -14, tension: 200, friction: 8, useNativeDriver: true }).start();
    clearTimeout(geocodeTimer.current);
  }, [t]);

  const onRegionChangeComplete = useCallback((region) => {
    Animated.spring(pinBounce, { toValue: 0, tension: 160, friction: 7, useNativeDriver: true }).start();
    setMapCenter({ lat: region.latitude, lng: region.longitude });
    clearTimeout(geocodeTimer.current);
    setResolvingAddr(true);
    geocodeTimer.current = setTimeout(async () => {
      const address = await reverseGeocode(region.latitude, region.longitude);
      setLiveAddress(address);
      setResolvingAddr(false);
    }, 400);
  }, []);

  const canConfirm = !!mapCenter && !!liveAddress && !resolvingAddr;

  return (
    <SheetModal visible={visible} onClose={onClose} theme={theme}>
      {({ bottomPad, close }) => {
        const confirmMapPin = () => {
          if (!canConfirm) return;
          onSelect({ lat: mapCenter.lat, lng: mapCenter.lng, description: liveAddress });
          close();
        };

        const handleResultPress = async (item) => {
          if (item.provider === 'photon') {
            onSelect({ lat: item.lat, lng: item.lng, description: item.description });
            close();
            return;
          }
          try {
            const res = await placesAPI.getDetails({
              placeId: item.placeId, sessionToken: sessionTokenRef.current,
            });
            const details = res?.data;
            if (!details) return;
            onSelect({
              lat: details.lat, lng: details.lng,
              description: details.formattedAddress || item.description,
            });
            sessionTokenRef.current = newSessionToken();
            close();
          } catch {
            sessionTokenRef.current = newSessionToken();
            Alert.alert(t('nearbyDrivers.addressErrorTitle'), t('nearbyDrivers.addressErrorBody'));
          }
        };

        return (
          <View style={{ flex: 1 }}>
            {/* ── Header ─────────────────────────────────────────────── */}
            <View style={s.header}>
              <View style={[s.dotWrap, { backgroundColor: accent + '1F' }]}>
                <View style={[s.dot, { backgroundColor: accent }]} />
              </View>
              <Text style={[s.title, { color: theme.foreground }]}>{title}</Text>
              <TouchableOpacity
                onPress={close}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={[s.closeBtn, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
                activeOpacity={0.8}
              >
                <Ionicons name="close" size={16} color={theme.hint} />
              </TouchableOpacity>
            </View>

            {/* ── Segmented tabs ─────────────────────────────────────── */}
            <View style={[s.tabs, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              {[
                { key: 'search', label: t('ui.LocationPickerSheet.search'), icon: 'search' },
                { key: 'map',    label: t('ui.LocationPickerSheet.map'),    icon: 'map-outline' },
              ].map((tb) => {
                const on = tab === tb.key;
                return (
                  <TouchableOpacity
                    key={tb.key}
                    style={[s.tab, on && { backgroundColor: accent }]}
                    onPress={() => setTab(tb.key)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name={tb.icon} size={14} color={on ? onAccent : theme.hint} />
                    <Text style={[s.tabTxt, { color: on ? onAccent : theme.hint }]}>{tb.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {tab === 'search' ? (
              <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1 }}
              >
                <View style={[s.inputWrap, { backgroundColor: theme.backgroundAlt, borderColor: accent + '66' }]}>
                  <Ionicons name="search" size={16} color={accent} />
                  <TextInput
                    style={[s.input, { color: theme.foreground }]}
                    placeholder={isPickup ? t('nearbyDrivers.searchPickupPlaceholder') : t('nearbyDrivers.searchDropoffPlaceholder')}
                    placeholderTextColor={theme.hint}
                    value={query}
                    onChangeText={search}
                    autoFocus
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="search"
                  />
                  {loading && <ActivityIndicator size="small" color={accent} />}
                  {query.length > 0 && !loading && (
                    <TouchableOpacity onPress={() => { setQuery(''); setResults([]); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Ionicons name="close-circle" size={18} color={theme.hint} />
                    </TouchableOpacity>
                  )}
                </View>

                <TouchableOpacity style={s.pinRow} onPress={() => setTab('map')} activeOpacity={0.8}>
                  <View style={[s.pinRowIcon, { backgroundColor: accent + '1A' }]}>
                    <Ionicons name="map-outline" size={16} color={accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.pinRowLabel, { color: accent }]}>{t('ui.LocationPickerSheet.placePinOnMap')}</Text>
                    <Text style={[s.pinRowSub, { color: theme.hint }]}>{t('ui.LocationPickerSheet.dragTheMapToSet')}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.hint} />
                </TouchableOpacity>
                <View style={[s.divider, { backgroundColor: theme.border }]} />

                <FlatList
                  data={results}
                  keyExtractor={(item) => String(item.id)}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: bottomPad }}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[s.resultRow, { borderBottomColor: theme.border }]}
                      onPress={() => handleResultPress(item)}
                      activeOpacity={0.75}
                    >
                      <View style={[s.resultIcon, { backgroundColor: accent + '14' }]}>
                        <Ionicons name="location-outline" size={15} color={accent} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.resultMain, { color: theme.foreground }]} numberOfLines={1}>{item.main}</Text>
                        {!!item.secondary && (
                          <Text style={[s.resultSub, { color: theme.hint }]} numberOfLines={1}>{item.secondary}</Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  )}
                  ListEmptyComponent={
                    query.length === 0 ? (
                      <View style={s.emptyWrap}>
                        <Ionicons name="search-outline" size={38} color={theme.border} />
                        <Text style={[s.emptyTitle, { color: theme.hint }]}>{t('ui.LocationPickerSheet.searchForALocation')}</Text>
                        <Text style={[s.emptySub, { color: theme.hint }]}>{t('ui.LocationPickerSheet.typeAnAddressLandmarkOr')}</Text>
                      </View>
                    ) : query.length < 3 ? (
                      <Text style={[s.keepTyping, { color: theme.hint }]}>{t('ui.LocationPickerSheet.keepTypingToSeeResults')}</Text>
                    ) : !loading ? (
                      <View style={s.emptyWrap}>
                        <Ionicons name="alert-circle-outline" size={34} color={theme.border} />
                        <Text style={[s.emptyTitle, { color: theme.hint }]}>{t('nearbyDrivers.noResultsFound')}</Text>
                        <Text style={[s.emptySub, { color: theme.hint }]}>{t('ui.LocationPickerSheet.tryADifferentSearchOr')}</Text>
                      </View>
                    ) : null
                  }
                />
              </KeyboardAvoidingView>
            ) : (
              /* ── Map tab: fixed centre pin, drag the map underneath ── */
              <View style={{ flex: 1 }}>
                <View style={{ flex: 1 }}>
                  <SmartMapView
                    style={StyleSheet.absoluteFillObject}
                    initialRegion={initialRegion}
                    showsUserLocation
                    onRegionChange={onRegionChange}
                    onRegionChangeComplete={onRegionChangeComplete}
                  />

                  {/* floating hint pill */}
                  <View style={s.hintWrap} pointerEvents="none">
                    <View style={[s.hintPill, { backgroundColor: theme.card + 'EE', borderColor: theme.border }]}>
                      <View style={[s.hintDot, { backgroundColor: accent }]} />
                      <Text style={[s.hintTxt, { color: theme.foreground }]}>
                        {mapHint ?? t('nearbyDrivers.mapHint')}
                      </Text>
                    </View>
                  </View>

                  {/* centre pin — tip lands exactly on the map centre = the saved coordinate */}
                  <View style={s.pinWrap} pointerEvents="none">
                    <View style={[s.pinShadow, { backgroundColor: accent + '55' }]} />
                    <Animated.View style={[s.pinBody, { transform: [{ translateY: pinBounce }] }]}>
                      <View style={[s.pinCircle, { backgroundColor: accent, shadowColor: accent }]}>
                        <Ionicons name={isPickup ? 'radio-button-on' : 'location'} size={20} color="#FFFFFF" />
                      </View>
                      <View style={[s.pinPoint, { borderTopColor: accent }]} />
                    </Animated.View>
                  </View>
                </View>

                {/* confirm bar — same structure as RequestRide's place-pin bar */}
                <View style={[s.confirmBar, { backgroundColor: theme.background, borderTopColor: theme.border, paddingBottom: bottomPad }]}>
                  <View style={s.confirmInner}>
                    <View style={[s.confirmDot, { backgroundColor: accent }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.confirmLabel, { color: theme.hint }]}>{capsLbl}</Text>
                      <Text style={[s.confirmAddr, { color: theme.foreground }]} numberOfLines={2}>
                        {resolvingAddr ? t('nearbyDrivers.locating') : (liveAddress || t('nearbyDrivers.moveMapToSelect'))}
                      </Text>
                    </View>
                    {resolvingAddr && <ActivityIndicator color={accent} size="small" style={{ marginLeft: 8 }} />}
                  </View>
                  <TouchableOpacity
                    style={[s.confirmBtn, { backgroundColor: accent, opacity: canConfirm ? 1 : 0.55 }]}
                    onPress={confirmMapPin}
                    disabled={!canConfirm}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="checkmark" size={18} color={onAccent} />
                    <Text style={[s.confirmBtnTxt, { color: onAccent }]}>{t('requestDelivery.confirmLocation')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        );
      }}
    </SheetModal>
  );
}

const s = StyleSheet.create({
  header:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, marginBottom: 14 },
  dotWrap:    { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  dot:        { width: 10, height: 10, borderRadius: 5 },
  title:      { flex: 1, fontSize: 18, fontWeight: '800' },
  closeBtn:   { width: 34, height: 34, borderRadius: 17, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },

  tabs:       { flexDirection: 'row', marginHorizontal: 20, marginBottom: 12, borderRadius: 14, borderWidth: 1, padding: 3, gap: 3 },
  tab:        { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 11 },
  tabTxt:     { fontSize: 13, fontWeight: '700' },

  inputWrap:  { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 6, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 14, height: 48 },
  input:      { flex: 1, fontSize: 15, fontWeight: '500', paddingVertical: 0 },
  pinRow:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  pinRowIcon: { width: 38, height: 38, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  pinRowLabel:{ fontSize: 14, fontWeight: '700', marginBottom: 2 },
  pinRowSub:  { fontSize: 11 },
  divider:    { height: StyleSheet.hairlineWidth, marginHorizontal: 20 },
  resultRow:  { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  resultIcon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  resultMain: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
  resultSub:  { fontSize: 12 },
  emptyWrap:  { alignItems: 'center', paddingTop: 44, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 4 },
  emptySub:   { fontSize: 12, textAlign: 'center', lineHeight: 18 },
  keepTyping: { fontSize: 13, textAlign: 'center', paddingTop: 36 },

  hintWrap:   { position: 'absolute', top: 12, left: 16, right: 16, alignItems: 'center', zIndex: 60 },
  hintPill:   { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 9 },
  hintDot:    { width: 8, height: 8, borderRadius: 4 },
  hintTxt:    { fontSize: 12, fontWeight: '600' },

  // The wrapper is exactly the pin's height and ends on the map centre, so the tip == the coordinate.
  pinWrap:    { position: 'absolute', top: '50%', left: '50%', width: 40, height: PIN_H, marginTop: -PIN_H, marginLeft: -20, alignItems: 'center', zIndex: 50 },
  pinShadow:  { position: 'absolute', bottom: -3, width: 14, height: 6, borderRadius: 7 },
  pinBody:    { position: 'absolute', bottom: 0, alignItems: 'center' },
  pinCircle:  { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 8, elevation: 8 },
  pinPoint:   { width: 0, height: 0, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 10, borderLeftColor: 'transparent', borderRightColor: 'transparent' },

  confirmBar: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 18, marginTop: -20 },
  confirmInner:{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  confirmDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  confirmLabel:{ fontSize: 9, fontWeight: '700', letterSpacing: 2, marginBottom: 4 },
  confirmAddr:{ fontSize: 14, fontWeight: '600', lineHeight: 20 },
  confirmBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, height: 52 },
  confirmBtnTxt:{ fontSize: 15, fontWeight: '800' },
});
