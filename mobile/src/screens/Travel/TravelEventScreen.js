// mobile/src/screens/Travel/TravelEventScreen.js
// One trip or event: photos, what is included, the plan to pay small small, the exact withdrawal rules, and a share button.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Image, Share, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money, dateText, timeText } from '../TagAlong/tagFormat';

const SITE = 'https://api.runserv.org/e';

export default function TravelEventScreen({ navigation, route }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [e, setE] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { travelAPI.event(route.params.id).then((r) => setE(r?.data?.event || null)).catch((x) => setError(x?.message || 'This event is not available.')); }, [route.params.id]);

  const [wl, setWl] = useState({ onWaitlist: false, qty: 0, offered: false });
  useEffect(() => { if (e?.soldOut) travelAPI.waitlist(e.id).then((r) => setWl(r?.data || wl)).catch(() => {}); }, [e?.id, e?.soldOut]);   // eslint-disable-line react-hooks/exhaustive-deps
  const toggleWait = async () => {
    try { const r = wl.onWaitlist ? await travelAPI.leaveWaitlist(e.id) : await travelAPI.joinWaitlist(e.id, 1); setWl({ ...wl, ...(r?.data || {}), onWaitlist: !!r?.data?.onWaitlist }); if (!wl.onWaitlist) Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), t('travel.waitDone', { defaultValue: 'You are on the list. We will tell you if a seat opens up.' })); }
    catch (x) { Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), x?.message || 'Could not do that.'); }
  };
  const share = async () => {
    try {
      const url = `${SITE}/${e.slug}`;
      const left = e.soldOut ? '' : e.seatsLeft <= 10 ? ` Only ${e.seatsLeft} seat${e.seatsLeft === 1 ? '' : 's'} left.` : '';
      await Share.share({ message: `${e.title}, ${dateText(e.startAt)}${e.city ? ` in ${e.city}` : ''}. From ${money(e.price, e.currency)}, pay small small.${left}\n${url}`, url });
    } catch { /* cancelled */ }
  };
  const block = (title, children) => (<View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}><Text style={[s.h, { color: theme.foreground }]}>{title}</Text>{children}</View>);
  const row = (a, b, bold) => (<View style={s.row}><Text style={{ color: theme.hint, flex: 1 }}>{a}</Text><Text style={{ color: theme.foreground, fontWeight: bold ? '800' : '600' }}>{b}</Text></View>);
  const bullets = (arr, icon, color) => arr.map((x, i) => (<View key={i} style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}><Ionicons name={icon} size={16} color={color} style={{ marginTop: 2 }} /><Text style={{ color: theme.foreground, flex: 1 }}>{x}</Text></View>));

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      {!e ? (
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20 }}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
          {error ? <Text style={{ color: theme.hint, marginTop: 30, textAlign: 'center' }}>{error}</Text> : <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} />}
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}>
            <View>
              {e.coverUrl ? <Image source={{ uri: e.coverUrl }} style={s.cover} resizeMode="cover" /> : <View style={[s.cover, { backgroundColor: theme.border }]} />}
              <TouchableOpacity onPress={() => navigation.goBack()} style={[s.fab, { top: insets.top + 8, left: 16 }]}><Ionicons name="chevron-back" size={22} color="#fff" /></TouchableOpacity>
              <TouchableOpacity onPress={share} style={[s.fab, { top: insets.top + 8, right: 16 }]}><Ionicons name="share-outline" size={22} color="#fff" /></TouchableOpacity>
            </View>
            <View style={{ padding: 20, gap: 14 }}>
              <View>
                <Text style={{ color: theme.foreground, fontSize: 24, fontWeight: '800' }}>{e.title}</Text>
                {!!e.summary && <Text style={{ color: theme.hint, marginTop: 4 }}>{e.summary}</Text>}
                <Text style={{ color: theme.hint, marginTop: 6 }}>{t('travel.by', { defaultValue: 'Organised by' })} {e.organiser}</Text>
                {e.ratingCount > 0 && <Text style={{ color: theme.foreground, marginTop: 4, fontWeight: '700' }}>{'★ '}{Number(e.ratingAvg).toFixed(1)} <Text style={{ color: theme.hint, fontWeight: '400' }}>({e.ratingCount})</Text></Text>}
                <TouchableOpacity onPress={() => navigation.navigate('TravelPhotos', { eventId: e.id, title: e.title, canAdd: false })} hitSlop={8}><Text style={{ color: theme.accent, marginTop: 6, fontWeight: '700' }}>{t('travel.seePhotos', { defaultValue: 'See photos' })}</Text></TouchableOpacity>
              </View>
              {block(t('travel.when', { defaultValue: 'When and where' }),
                <>{row(t('travel.starts', { defaultValue: 'Starts' }), `${dateText(e.startAt)}, ${timeText(e.startAt)}`)}
                  {!!e.endAt && row(t('travel.ends', { defaultValue: 'Ends' }), `${dateText(e.endAt)}, ${timeText(e.endAt)}`)}
                  {!!(e.venueName || e.city) && row(t('travel.where', { defaultValue: 'Where' }), [e.venueName, e.city].filter(Boolean).join(', '))}
                  {!!e.venueAddress && <Text style={{ color: theme.hint, marginTop: 2 }}>{e.venueAddress}</Text>}
                  {row(t('travel.seats', { defaultValue: 'Seats left' }), e.soldOut ? t('travel.soldOut', { defaultValue: 'Sold out' }) : String(e.seatsLeft))}
                  {e.minParticipants > 0 && <Text style={{ color: theme.hint, marginTop: 6 }}>{t('travel.minNote', { defaultValue: 'Needs at least {{n}} people to go ahead. If it does not, you get everything back.', n: e.minParticipants })}</Text>}</>)}
              {!!e.description && block(t('travel.about', { defaultValue: 'About' }), <Text style={{ color: theme.foreground, lineHeight: 21 }}>{e.description}</Text>)}
              {e.includes.length > 0 && block(t('travel.included', { defaultValue: 'Included' }), bullets(e.includes, 'checkmark-circle', '#2e9e5b'))}
              {e.excludes.length > 0 && block(t('travel.notIncluded', { defaultValue: 'Not included' }), bullets(e.excludes, 'close-circle', '#c0392b'))}
              {e.itinerary.length > 0 && block(t('travel.plan', { defaultValue: 'Plan' }), e.itinerary.map((x, i) => (<View key={i} style={{ marginTop: 6 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{x.when ? `${x.when}: ` : ''}{x.title}</Text>{!!x.detail && <Text style={{ color: theme.hint }}>{x.detail}</Text>}</View>)))}
              {e.isInternational && e.travelDocsRequired.length > 0 && block(t('travel.docs', { defaultValue: 'Documents you need' }), <>{bullets(e.travelDocsRequired, 'document-text', theme.accent)}<Text style={{ color: theme.hint, marginTop: 6 }}>{t('travel.docsNote', { defaultValue: 'You are responsible for having these. A missing document is not a reason for a refund.' })}</Text></>)}
              {block(t('travel.pay', { defaultValue: 'How you pay' }),
                e.plan.available ? (
                  <>{row(t('travel.total', { defaultValue: 'Total' }), money(e.plan.total, e.currency), true)}
                    {row(t('travel.deposit', { defaultValue: 'Deposit to book' }), money(e.plan.deposit, e.currency))}
                    {row(t('travel.balance', { defaultValue: 'Balance' }), money(e.plan.balance, e.currency))}
                    {row(t('travel.balanceBy', { defaultValue: 'Balance due by' }), dateText(e.plan.balanceDueAt))}
                    <Text style={{ color: theme.hint, marginTop: 6 }}>{t('travel.graceNote', { defaultValue: 'If you miss the date you get {{h}} hours to pay. After that the booking lapses.', h: e.plan.graceHours })}</Text></>
                ) : (<>{row(t('travel.total', { defaultValue: 'Total' }), money(e.plan.total, e.currency), true)}<Text style={{ color: theme.hint, marginTop: 6 }}>{t('travel.payFull', { defaultValue: 'This one is paid in full when you book.' })}</Text></>))}
              {block(t('travel.withdraw', { defaultValue: 'If you withdraw' }),
                <>{e.withdrawal.map((w, i) => (<View key={i} style={{ marginTop: 6 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{w.when}</Text><Text style={{ color: theme.hint }}>{w.text}</Text></View>))}
                  <Text style={{ color: theme.hint, marginTop: 8 }}>{t('travel.cancelNote', { defaultValue: 'If Runserv or the organiser cancels, you get back everything you paid.' })}</Text>
                  {!!e.cancellationText && <Text style={{ color: theme.hint, marginTop: 4 }}>{e.cancellationText}</Text>}</>)}
            </View>
          </ScrollView>
          <View style={[s.bar, { paddingBottom: insets.bottom + 12, backgroundColor: theme.background, borderTopColor: theme.border }]}>
            <View style={{ flex: 1 }}><Text style={{ color: theme.hint, fontSize: 12 }}>{t('travel.from', { defaultValue: 'From' })}</Text><Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 18 }}>{money(e.plan.available ? e.plan.deposit : e.price, e.currency)}</Text></View>
            <TouchableOpacity onPress={e.soldOut ? toggleWait : () => navigation.navigate('TravelBook', { event: e, inviteCode: route.params?.inviteCode })} style={[s.cta, { backgroundColor: e.soldOut && wl.onWaitlist ? theme.border : theme.accent }]}>
              <Text style={{ color: e.soldOut && wl.onWaitlist ? theme.foreground : '#fff', fontWeight: '800' }}>{e.soldOut ? (wl.onWaitlist ? t('travel.leaveWait', { defaultValue: 'Leave waiting list' }) : t('travel.joinWait', { defaultValue: 'Join waiting list' })) : t('travel.book', { defaultValue: 'Book now' })}</Text>
            </TouchableOpacity>
          </View>
        </>)}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  cover: { width: '100%', height: 240 },
  fab: { position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  block: { borderWidth: 1, borderRadius: 16, padding: 16 },
  h: { fontSize: 16, fontWeight: '800', marginBottom: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: 12 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  cta: { paddingHorizontal: 20, paddingVertical: 14, borderRadius: 14 },
});
