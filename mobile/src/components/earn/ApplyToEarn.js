// mobile/src/components/earn/ApplyToEarn.js
// "Own a car, bike or van? Earn with Runserv." One account: a rider applies to drive or deliver with the same sign-in.
// Used inside the Customer app (ApplyToEarnScreen) and inside the Driver app for a rider who signed in there.
// The server does the work (POST /users/apply-to-earn); vehicle and documents are then collected in the Driver app.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Linking, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { userAPI } from '../../services/api';
import { APP_VARIANT } from '../../config/variant';
import { otherAppStoreUrl } from '../../utils/otherAppLink';
import { PrimaryButton } from '../auth/AuthKit';

const OPTIONS = [
  { id: 'DRIVER',           title: 'Drive passengers', sub: 'Own a car? Give rides and earn.',               icon: 'car-sport-outline', accent: '#10B981' },
  { id: 'DELIVERY_PARTNER', title: 'Deliver packages', sub: 'Own a bike, motorbike or van? Deliver and earn.', icon: 'bicycle-outline',   accent: '#F59E0B' },
];
const NAME = { DRIVER: 'driver', DELIVERY_PARTNER: 'courier' };

export default function ApplyToEarn() {
  const { theme } = useTheme();
  const { user, updateUser } = useAuth();
  const inDriverApp = APP_VARIANT.id === 'driver';
  const applied = user?.accountRole && ['DRIVER', 'DELIVERY_PARTNER'].includes(user.accountRole) ? user.accountRole : null;
  const [choice, setChoice] = useState(applied);
  const [busy, setBusy]     = useState(false);
  const [done, setDone]     = useState(!!applied);
  const store = otherAppStoreUrl();

  const submit = async () => {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const res = await userAPI.applyToEarn(choice);
      const role = res?.data?.role || choice;
      await updateUser({ role });                 // in the Driver app this opens the driver onboarding straight away
      setDone(true);
    } catch (err) {
      const msg = err?.message || (Array.isArray(err?.errors) && err.errors.map((e) => e.msg).join('\n')) || 'Could not start your application. Please try again.';
      Alert.alert('Application', msg);
    } finally { setBusy(false); }
  };

  if (done && !inDriverApp) {
    return (
      <View>
        <View style={[s.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
          <Ionicons name="checkmark-circle" size={30} color="#10B981" />
          <Text style={[s.h, { color: theme.foreground }]}>Your {NAME[choice || applied] || 'driver'} application has started</Text>
          <Text style={[s.p, { color: theme.hint }]}>
            There is one last step, in the Runserv Driver app. Sign in there with the same email or phone and password,
            then add your vehicle and documents. We review them and tell you when you are approved.
          </Text>
        </View>
        {!!store && <PrimaryButton theme={theme} label="Get Runserv Driver" icon="open-outline" onPress={() => Linking.openURL(store).catch(() => {})} style={{ marginTop: 14 }} />}
        <Text style={[s.fine, { color: theme.hint }]}>You can keep booking rides and sending packages in this app as usual.</Text>
      </View>
    );
  }

  return (
    <View>
      {OPTIONS.map((o) => {
        const on = choice === o.id;
        return (
          <TouchableOpacity key={o.id} activeOpacity={0.85} onPress={() => setChoice(o.id)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={[s.opt, { backgroundColor: theme.backgroundAlt, borderColor: on ? o.accent : theme.border, borderWidth: on ? 2 : 1 }]}>
            <View style={[s.ico, { backgroundColor: o.accent + '22' }]}><Ionicons name={o.icon} size={24} color={o.accent} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[s.optT, { color: theme.foreground }]}>{o.title}</Text>
              <Text style={[s.optS, { color: theme.hint }]}>{o.sub}</Text>
            </View>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? o.accent : theme.hint} />
          </TouchableOpacity>
        );
      })}
      <Text style={[s.fine, { color: theme.hint, textAlign: 'left', marginTop: 6 }]}>
        Same account, same sign-in. You will add your vehicle and documents next, and you can only take jobs once we approve you.
      </Text>
      <PrimaryButton theme={theme} label="Start my application" icon="arrow-forward" busy={busy} disabled={!choice} onPress={submit} style={{ marginTop: 14 }} />
    </View>
  );
}

const s = StyleSheet.create({
  opt:  { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 10 },
  ico:  { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  optT: { fontSize: 16, fontWeight: '700' },
  optS: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  card: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 8 },
  h:    { fontSize: 18, fontWeight: '800' },
  p:    { fontSize: 14, lineHeight: 20 },
  fine: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', marginTop: 12 },
});
