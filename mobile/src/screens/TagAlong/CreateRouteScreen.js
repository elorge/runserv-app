// mobile/src/screens/TagAlong/CreateRouteScreen.js
// Add or edit a route: start and end (map), days, times, seats, seat price (shown with the allowed range), pickup points.
// When editing, the start and end cannot change (make a new route instead).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import LocationPickerSheet from '../../components/LocationPickerSheet';
import { DAY_NAMES } from './HostRoutesScreen';

const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const MAX_POINTS = 5;

export default function CreateRouteScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const editing = nav?.params?.route || null;

  const [origin, setOrigin] = useState(editing ? editing.origin : null);
  const [dest, setDest] = useState(editing ? editing.destination : null);
  const [days, setDays] = useState(editing ? editing.daysOfWeek : 31);
  const [out, setOut] = useState(editing?.outboundTime || '07:00');
  const [back, setBack] = useState(editing ? (editing.returnTime || '') : '18:00');
  const [seats, setSeats] = useState(String(editing?.seats || 3));
  const [price, setPrice] = useState(editing ? String(editing.seatPrice) : '');
  const [backPrice, setBackPrice] = useState(editing?.returnSeatPrice ? String(editing.returnSeatPrice) : '');
  const [points, setPoints] = useState(editing ? editing.pickupPoints.map((p) => ({ label: p.label, lat: p.lat, lng: p.lng, offsetMinutes: p.offsetMinutes })) : []);
  const [stops, setStops] = useState(editing ? (editing.stops || []).map((x) => ({ label: x.label, lat: x.lat, lng: x.lng, pricePercent: String(x.pricePercent) })) : []);
  const [picker, setPicker] = useState(null);       // 'origin' | 'dest' | 'point'
  const [women, setWomen] = useState(null);
  const [womenOnly, setWomenOnly] = useState(false);
  React.useEffect(() => { if (!editing) tagAPI.women().then((r) => setWomen(r?.data || null)).catch(() => {}); }, [editing]);
  const [band, setBand] = useState(null);           // { distanceKm, currency, band:{min,max}, feePercent, maxSeats }
  const [fields, setFields] = useState({});
  const [saving, setSaving] = useState(false);
  const bandSeq = useRef(0);

  useEffect(() => {
    if (!origin || !dest) { setBand(null); return; }
    const seq = ++bandSeq.current;
    tagAPI.priceBand({ originLat: origin.lat, originLng: origin.lng, destLat: dest.lat, destLng: dest.lng })
      .then((r) => { if (seq === bandSeq.current) setBand(r?.data); }).catch(() => { if (seq === bandSeq.current) setBand(null); });
  }, [origin?.lat, origin?.lng, dest?.lat, dest?.lng]);

  const toggleDay = (i) => setDays((d) => d ^ (1 << i));
  const priceNum = Number(price);
  const fee = band && priceNum > 0 ? Math.round((priceNum * band.feePercent) / 100) : null;

  const pick = (sel) => {
    const p = { label: sel.description, lat: sel.lat, lng: sel.lng };
    if (picker === 'origin') { setOrigin(p); if (!points.length) setPoints([{ ...p, offsetMinutes: 0 }]); }
    else if (picker === 'dest') setDest(p);
    else if (picker === 'stop') setStops((a) => (a.length < 3 ? [...a, { ...p, pricePercent: '60' }] : a));
    else if (picker === 'point') setPoints((a) => (a.length < MAX_POINTS ? [...a, { ...p, offsetMinutes: 0 }] : a));
    setPicker(null);
  };

  const submit = async () => {
    const body = {
      origin, destination: dest, daysOfWeek: days, outboundTime: out.trim(), returnTime: back.trim() || null, seats: Number(seats),
      seatPrice: priceNum, returnSeatPrice: back.trim() && backPrice ? Number(backPrice) : undefined,
      pickupPoints: points.map((p) => ({ ...p, offsetMinutes: Number(p.offsetMinutes) || 0 })),
      stops: stops.map((x) => ({ ...x, pricePercent: Number(x.pricePercent) || 0 })),
      ...(!editing && womenOnly && { womenOnly: true }),
    };
    const local = {};
    if (!origin) local.origin = 'Choose your starting point.';
    if (!dest) local.destination = 'Choose your destination.';
    if (!days) local.daysOfWeek = 'Pick at least one day.';
    if (!isTime(body.outboundTime)) local.outboundTime = 'Use the 24-hour format, for example 07:00.';
    if (body.returnTime && !isTime(body.returnTime)) local.returnTime = 'Use the 24-hour format, for example 18:00.';
    if (!(priceNum > 0)) local.seatPrice = 'Enter a seat price.';
    if (!points.length) local.pickupPoints = 'Add at least one pickup point.';
    setFields(local);
    if (Object.keys(local).length) return;
    setSaving(true);
    try {
      const r = editing ? await tagAPI.updateRoute(editing.id, body) : await tagAPI.createRoute(body);
      const status = r?.data?.route?.status;
      Alert.alert(t('tag.title', { defaultValue: 'Tag along' }),
        status === 'ACTIVE' ? t('tag.routeLive', { defaultValue: 'Your route is live. Riders can book your seats.' }) : t('tag.routeSent', { defaultValue: 'Sent for review. You will get a notification once it is decided.' }),
        [{ text: 'OK', onPress: () => navigation.goBack() }]);
    } catch (e) {
      if (e?.code === 'TAG_TERMS_REQUIRED') { navigation.navigate('TagTerms', { role: 'HOST' }); return; }
      const d = e?.details || e?.response?.data?.details;
      if (d?.fields) setFields(d.fields);
      Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not save the route.');
    } finally { setSaving(false); }
  };

  const Field = ({ label, error, children }) => (
    <View style={{ marginBottom: 14 }}>
      <Text style={[s.label, { color: theme.hint }]}>{label}</Text>
      {children}
      {!!error && <Text style={s.err}>{error}</Text>}
    </View>
  );
  const input = [s.input, { borderColor: theme.border, color: theme.foreground, backgroundColor: theme.card }];
  const placeRow = (value, onPress, placeholder, locked) => (
    <TouchableOpacity disabled={locked} onPress={onPress} style={[s.input, s.place, { borderColor: theme.border, backgroundColor: theme.card, opacity: locked ? 0.6 : 1 }]}>
      <Ionicons name="location-outline" size={18} color={theme.accent} />
      <Text style={{ flex: 1, color: value ? theme.foreground : theme.hint }} numberOfLines={1}>{value?.label || placeholder}</Text>
    </TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{editing ? t('tag.editRoute', { defaultValue: 'Edit route' }) : t('tag.addRoute', { defaultValue: 'Add a route' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        {editing && <Text style={{ color: theme.hint, marginBottom: 12 }}>{t('tag.lockedPlaces', { defaultValue: 'The start and end cannot be changed. To go somewhere else, close this route and add a new one.' })}</Text>}
        <Field label={t('tag.from', { defaultValue: 'From' })} error={fields.origin}>{placeRow(origin, () => setPicker('origin'), t('tag.pickStart', { defaultValue: 'Choose your starting point' }), !!editing)}</Field>
        <Field label={t('tag.to', { defaultValue: 'To' })} error={fields.destination}>{placeRow(dest, () => setPicker('dest'), t('tag.pickEnd', { defaultValue: 'Choose your destination' }), !!editing)}</Field>

        <Field label={t('tag.days', { defaultValue: 'Days you make this trip' })} error={fields.daysOfWeek}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {DAY_NAMES.map((d, i) => { const on = !!(days & (1 << i)); return (
              <TouchableOpacity key={d} onPress={() => toggleDay(i)} style={[s.chip, { borderColor: on ? theme.accent : theme.border, backgroundColor: on ? theme.accent : 'transparent' }]}>
                <Text style={{ color: on ? '#fff' : theme.foreground, fontWeight: '700', fontSize: 12 }}>{d}</Text>
              </TouchableOpacity>); })}
          </View>
        </Field>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}><Field label={t('tag.leave', { defaultValue: 'You leave (24h)' })} error={fields.outboundTime}><TextInput style={input} value={out} onChangeText={setOut} placeholder="07:00" placeholderTextColor={theme.hint} keyboardType="numbers-and-punctuation" maxLength={5} /></Field></View>
          <View style={{ flex: 1 }}><Field label={t('tag.back', { defaultValue: 'Coming back (optional)' })} error={fields.returnTime}><TextInput style={input} value={back} onChangeText={setBack} placeholder="18:00" placeholderTextColor={theme.hint} keyboardType="numbers-and-punctuation" maxLength={5} /></Field></View>
        </View>

        {!editing && women?.enabled && women.status === 'VERIFIED' && (
          <TouchableOpacity onPress={() => setWomenOnly((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <Ionicons name={womenOnly ? 'checkbox' : 'square-outline'} size={22} color={womenOnly ? theme.accent : theme.hint} />
            <Text style={{ flex: 1, color: theme.foreground }}>{t('tag.womenOnlyRoute', { defaultValue: 'Women riders only. Only verified women can see and book this route.' })}</Text>
          </TouchableOpacity>
        )}
        <Field label={t('tag.seatsOffered', { defaultValue: 'Seats you offer' })} error={fields.seats}>
          <TextInput style={input} value={seats} onChangeText={setSeats} keyboardType="number-pad" maxLength={1} />
        </Field>

        <Field label={`${t('tag.seatPrice', { defaultValue: 'Price per seat' })}${band ? ` (${band.currency})` : ''}`} error={fields.seatPrice}>
          <TextInput style={input} value={price} onChangeText={setPrice} keyboardType="number-pad" placeholder={band ? String(band.band.min) : ''} placeholderTextColor={theme.hint} />
          {band && <Text style={{ color: theme.hint, fontSize: 12, marginTop: 4 }}>
            {t('tag.allowed', { defaultValue: 'Allowed for this route:' })} {band.currency} {band.band.min.toLocaleString()} – {band.band.max.toLocaleString()} · {band.distanceKm} km
            {fee !== null ? `\n${t('tag.riderPays', { defaultValue: 'A rider pays' })} ${band.currency} ${(priceNum + fee).toLocaleString()} (${t('tag.youGet', { defaultValue: 'you receive' })} ${band.currency} ${priceNum.toLocaleString()})` : ''}
          </Text>}
        </Field>
        {!!back.trim() && (
          <Field label={t('tag.backPrice', { defaultValue: 'Price per seat, coming back (optional)' })} error={fields.returnSeatPrice}>
            <TextInput style={input} value={backPrice} onChangeText={setBackPrice} keyboardType="number-pad" placeholder={price || ''} placeholderTextColor={theme.hint} />
          </Field>
        )}

        <Field label={t('tag.pickups', { defaultValue: 'Pickup points' })} error={fields.pickupPoints}>
          {points.map((p, i) => (
            <View key={`${p.lat}-${p.lng}-${i}`} style={[s.point, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={{ flex: 1, color: theme.foreground }} numberOfLines={2}>{p.label}</Text>
              <TextInput style={[s.mins, { borderColor: theme.border, color: theme.foreground }]} value={String(p.offsetMinutes ?? 0)} keyboardType="number-pad" maxLength={3}
                onChangeText={(v) => setPoints((a) => a.map((x, j) => (j === i ? { ...x, offsetMinutes: v.replace(/\D/g, '') } : x)))} />
              <Text style={{ color: theme.hint, fontSize: 11, marginHorizontal: 4 }}>{t('tag.minAfter', { defaultValue: 'min after' })}</Text>
              <TouchableOpacity onPress={() => setPoints((a) => a.filter((_, j) => j !== i))} hitSlop={10}><Ionicons name="close-circle" size={20} color="#E05555" /></TouchableOpacity>
            </View>
          ))}
          {points.length < MAX_POINTS && (
            <TouchableOpacity onPress={() => setPicker('point')} style={[s.add, { borderColor: theme.accent }]}>
              <Ionicons name="add" size={18} color={theme.accent} /><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('tag.addPickup', { defaultValue: 'Add a pickup point' })}</Text>
            </TouchableOpacity>
          )}
        </Field>

        <Field label={t('tag.stops', { defaultValue: 'Drop-off stops (optional)' })} error={fields.stops}>
          <Text style={{ color: theme.hint, fontSize: 12, marginBottom: 6 }}>{t('tag.stopsHelp', { defaultValue: 'Places along the way where a rider can get off for a part of the price. Stops further along must cost more. Outward trips only.' })}</Text>
          {stops.map((p, i) => (
            <View key={`${p.lat}-${p.lng}-${i}`} style={[s.point, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={{ flex: 1, color: theme.foreground }} numberOfLines={2}>{p.label}</Text>
              <TextInput style={[s.mins, { borderColor: theme.border, color: theme.foreground }]} value={String(p.pricePercent ?? '')} keyboardType="number-pad" maxLength={2}
                onChangeText={(v) => setStops((a) => a.map((x, j) => (j === i ? { ...x, pricePercent: v.replace(/\D/g, '') } : x)))} />
              <Text style={{ color: theme.hint, fontSize: 11, marginHorizontal: 4 }}>{t('tag.pctOfPrice', { defaultValue: '% of price' })}</Text>
              <TouchableOpacity onPress={() => setStops((a) => a.filter((_, j) => j !== i))} hitSlop={10}><Ionicons name="close-circle" size={20} color="#E05555" /></TouchableOpacity>
            </View>
          ))}
          {stops.length < 3 && (
            <TouchableOpacity onPress={() => setPicker('stop')} style={[s.add, { borderColor: theme.accent }]}>
              <Ionicons name="add" size={18} color={theme.accent} /><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('tag.addStop', { defaultValue: 'Add a drop-off stop' })}</Text>
            </TouchableOpacity>
          )}
        </Field>

        <TouchableOpacity disabled={saving} onPress={submit} style={[s.btn, { backgroundColor: theme.accent, opacity: saving ? 0.7 : 1 }]}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{editing ? t('tag.save', { defaultValue: 'Save changes' }) : t('tag.sendReview', { defaultValue: 'Send for review' })}</Text>}
        </TouchableOpacity>
        <Text style={{ color: theme.hint, fontSize: 12, textAlign: 'center', marginTop: 10 }}>{t('tag.reviewNote', { defaultValue: 'Runserv checks every route before riders can see it. Prices must stay inside the allowed range.' })}</Text>
      </ScrollView>

      <LocationPickerSheet visible={picker !== null} type={picker === 'dest' || picker === 'stop' ? 'dropoff' : 'pickup'} onClose={() => setPicker(null)} onSelect={pick} pickupCoords={origin ? { latitude: origin.lat, longitude: origin.lng } : null} theme={theme} />
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  label: { fontSize: 12, marginBottom: 4, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 14, height: 48, paddingHorizontal: 14, fontSize: 16 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  err: { color: '#E05555', fontSize: 12, marginTop: 4 },
  chip: { flex: 1, height: 40, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  point: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 10, marginBottom: 8 },
  mins: { width: 46, height: 34, borderWidth: 1, borderRadius: 10, textAlign: 'center', marginLeft: 8 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, height: 44 },
  btn: { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
