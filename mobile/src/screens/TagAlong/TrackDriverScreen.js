// mobile/src/screens/TagAlong/TrackDriverScreen.js
// A rider follows the car: time to their own pickup, distance, and a map with the car and the pickup point.
import React, { useCallback, useEffect, useState } from 'react';
import { SosButton, ReportButton, ShareTripButton, StarRow } from '../../components/TagSafety';
import { useActiveTrip } from '../../hooks/useActiveTrip';

import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import MapView, { Marker } from '../../shims/MapView';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';

export default function TrackDriverScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { id } = nav.params;
  const [d, setD] = useState(null);
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  useActiveTrip('tag-rider', !!d?.live);

  const load = useCallback(() => tagAPI.track(id).then((r) => { setD(r?.data); setError(''); }).catch((e) => setError(e?.message || 'Could not load.')), [id]);
  useEffect(() => { load(); const h = setInterval(load, 10000); return () => clearInterval(h); }, [load]);
  useEffect(() => { tagAPI.booking(id).then((r) => setBooking(r?.data?.booking)).catch(() => {}); }, [id]);

  const pickup = booking?.pickup;
  const car = d?.location;
  const headline = !d ? '' : !d.live ? t('tag.tripNotRunning', { defaultValue: 'This trip is not running.' })
    : d.bookingStatus === 'BOARDED' ? t('tag.onYourWay', { defaultValue: 'You are on your way.' })
    : d.arrived ? t('tag.driverHere', { defaultValue: 'Your driver is at your pickup point.' })
    : d.etaMinutes ? `${t('tag.driverIn', { defaultValue: 'Your driver is about' })} ${d.etaMinutes} ${t('tag.min', { defaultValue: 'min away' })}`
    : (d.message || t('tag.waitLoc', { defaultValue: 'Waiting for the driver\'s location.' }));

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      {car && pickup ? (
        <MapView style={StyleSheet.absoluteFill} region={{ latitude: (car.lat + pickup.lat) / 2, longitude: (car.lng + pickup.lng) / 2, latitudeDelta: Math.max(0.02, Math.abs(car.lat - pickup.lat) * 2.2), longitudeDelta: Math.max(0.02, Math.abs(car.lng - pickup.lng) * 2.2) }}>
          <Marker coordinate={{ latitude: car.lat, longitude: car.lng }} title={t('tag.car', { defaultValue: 'Your driver' })} pinColor={theme.accent} />
          <Marker coordinate={{ latitude: pickup.lat, longitude: pickup.lng }} title={pickup.label} />
        </MapView>
      ) : null}
      <TouchableOpacity onPress={() => navigation.goBack()} style={[s.back, { top: insets.top + 8, backgroundColor: theme.card }]}><Ionicons name="chevron-back" size={24} color={theme.foreground} /></TouchableOpacity>
      <View style={[s.sheet, { backgroundColor: theme.card, borderColor: theme.border, paddingBottom: insets.bottom + 16 }]}>
        {!d && !error && <ActivityIndicator color={theme.accent} />}
        {!!error && <Text style={{ color: '#E05555' }}>{error}</Text>}
        {!!d && <>
          <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{headline}</Text>
          {!!d.pickupLabel && !d.arrived && d.bookingStatus === 'HELD' && <Text style={{ color: theme.hint, marginTop: 4 }}>{d.pickupLabel}{d.distanceKm ? ` · ${d.distanceKm} km` : ''}</Text>}
          {car && <Text style={{ color: theme.hint, fontSize: 12, marginTop: 6 }}>{t('tag.updated', { defaultValue: 'Updated' })} {car.ageSeconds < 90 ? `${car.ageSeconds}s` : `${Math.round(car.ageSeconds / 60)} min`} {t('tag.ago', { defaultValue: 'ago' })}</Text>}
          {booking?.boardingCode && d.bookingStatus === 'HELD' && <Text style={{ color: theme.foreground, marginTop: 10 }}>{t('tag.boardingCode', { defaultValue: 'Boarding code. Show it to your driver.' })} <Text style={{ fontWeight: '800', letterSpacing: 4 }}>{booking.boardingCode}</Text></Text>}
          {d.live && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <ShareTripButton bookingId={id} theme={theme} />
              <SosButton tripId={booking?.tripId || booking?.trip?.id || d.tripId} theme={theme} style={{ flex: 1 }} />
            </View>
          )}
          {d.live && (booking?.tripId || booking?.trip?.id || d.tripId) ? <ReportButton tripId={booking?.tripId || booking?.trip?.id || d.tripId} theme={theme} /> : null}
        </>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  back: { position: 'absolute', left: 16, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  sheet: { borderTopWidth: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
});
