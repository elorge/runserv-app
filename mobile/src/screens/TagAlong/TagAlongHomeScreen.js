// mobile/src/screens/TagAlong/TagAlongHomeScreen.js
// Entry to Tag Along. Slice 1: host status and "Become a host". Rider search and booking arrive in later slices.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import TagGrowthCards from './TagGrowthCards';

export default function TagAlongHomeScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [host, setHost] = useState(undefined);   // undefined = loading, null = not a host
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    tagAPI.hostMe().then((r) => setHost(r?.data?.host ?? null)).catch((e) => { setHost(null); setError(e?.message || ''); });
  }, []);
  useFocusEffect(load);

  const card = [s.card, { backgroundColor: theme.card, borderColor: theme.border }];
  const apply = () => navigation.navigate('BecomeHost');
  const status = host?.status;

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.title', { defaultValue: 'Tag along' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
        <Text style={[s.lead, { color: theme.hint }]}>{t('tag.lead', { defaultValue: 'Going to work anyway? Share your empty seats and cover your fuel. Or ride along with someone heading your way.' })}</Text>

        <View style={card}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('tag.rideTitle', { defaultValue: 'Find a ride' })}</Text>
          <Text style={{ color: theme.hint, marginBottom: 12 }}>{t('tag.rideIntro', { defaultValue: 'Pick where you are going and see who is heading your way. You pay in the app; the driver never collects cash.' })}</Text>
          <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('FindRide')}><Text style={s.btnTxt}>{t('tag.findRide', { defaultValue: 'Find a ride' })}</Text></TouchableOpacity>
          <TouchableOpacity style={{ alignItems: 'center', paddingTop: 14 }} onPress={() => navigation.navigate('MyTagBookings')}><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('tag.myBookings', { defaultValue: 'My bookings' })}</Text></TouchableOpacity>
        </View>

        <TagGrowthCards cardStyle={card} navigation={navigation} />

        <View style={card}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('tag.hostTitle', { defaultValue: 'Offer your seats' })}</Text>
          {host === undefined && <ActivityIndicator color={theme.accent} style={{ marginTop: 8 }} />}
          {host === null && host !== undefined && (
            <>
              <Text style={{ color: theme.hint, marginBottom: 12 }}>{error || t('tag.hostIntro', { defaultValue: 'Add your ID, licence and car. We check every host before any rider can book.' })}</Text>
              <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={apply}><Text style={s.btnTxt}>{t('tag.becomeHost', { defaultValue: 'Become a host' })}</Text></TouchableOpacity>
            </>
          )}
          {status === 'PENDING' && <Text style={{ color: theme.hint }}>{t('tag.pending', { defaultValue: 'We are reviewing your application. You will get a notification once it is decided.' })}</Text>}
          {status === 'APPROVED' && (
            <>
              <Text style={{ color: theme.hint, marginBottom: 12 }}>{t('tag.approved', { defaultValue: 'You are an approved host. Add the trip you make regularly and riders can book your empty seats.' })}</Text>
              <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('HostRoutes')}><Text style={s.btnTxt}>{t('tag.myRoutes', { defaultValue: 'My routes' })}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent, marginTop: 10 }]} onPress={() => navigation.navigate('HostTrips')}><Text style={s.btnTxt}>{t('tag.myTrips', { defaultValue: 'Today\'s trips' })}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent, marginTop: 10 }]} onPress={() => navigation.navigate('HostEarnings')}><Text style={s.btnTxt}>{t('tag.earnings', { defaultValue: 'My earnings' })}</Text></TouchableOpacity>
            </>
          )}
          {status === 'REJECTED' && (
            <>
              <Text style={{ color: '#E05555', marginBottom: 6 }}>{t('tag.rejected', { defaultValue: 'Your application was not approved.' })}</Text>
              {!!host.rejectionReason && <Text style={{ color: theme.foreground, marginBottom: 12 }}>{host.rejectionReason}</Text>}
              <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={apply}><Text style={s.btnTxt}>{t('tag.fixAndApply', { defaultValue: 'Fix and apply again' })}</Text></TouchableOpacity>
            </>
          )}
          {status === 'SUSPENDED' && <Text style={{ color: '#E05555' }}>{t('tag.suspended', { defaultValue: 'Your host account is suspended. Please contact support.' })}{host.rejectionReason ? `\n${host.rejectionReason}` : ''}</Text>}
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  lead: { fontSize: 15, lineHeight: 22, marginBottom: 18 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18, marginBottom: 14 },
  h: { fontSize: 17, fontWeight: '800', marginBottom: 6 },
  btn: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
