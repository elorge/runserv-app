// mobile/src/screens/Driver/FleetCodeScreen.js — "Join a fleet": the driver gets a short single-use code to give their fleet owner.
// The owner enters it in the fleet portal, sees this driver's name and photo to confirm, and links them to a vehicle.
// The server (POST /drivers/fleet-code) only issues a code to an approved driver who is not already on a fleet vehicle, and stores only a
// hash, so the code is shown once: leaving the screen and coming back means getting a new code (which cancels the old one).
import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, StatusBar, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { driverAPI, partnerAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const RED = '#E05555';

export default function FleetCodeScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  // Drivers and couriers use the same screen; each asks their own endpoint (the server checks the right profile).
  const codeAPI = user?.role === 'DELIVERY_PARTNER' ? partnerAPI : driverAPI;
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState(null);   // { code, expiresAt }
  const [error, setError] = useState(null);

  const getCode = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const r = await codeAPI.createFleetCode();
      setIssued(r?.data?.data ?? r?.data ?? null);
    } catch (e) {
      // The client rejects with the server's body, so e.message is the server's reason: it says exactly why (already on a fleet, not approved yet, too many codes). Show it as it is.
      setError(e?.message || e?.response?.data?.message || t('fleetCode.errorTitle', { defaultValue: "Couldn't create a code" }));
    } finally { setBusy(false); }
  }, [t, codeAPI]);

  const share = useCallback(() => {
    if (!issued?.code) return;
    Share.share({ message: t('fleetCode.shareMessage', { code: issued.code, defaultValue: `My Runserv fleet code is ${issued.code}. Enter it in your Runserv fleet portal to link me to a vehicle.` }) }).catch(() => {});
  }, [issued, t]);

  const when = issued?.expiresAt ? new Date(issued.expiresAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : '';

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[s.back, { backgroundColor: theme.pill, borderColor: theme.pillBorder }]} accessibilityRole="button" accessibilityLabel={t('common.back', { defaultValue: 'Back' })}>
          <Ionicons name="chevron-back" size={20} color={theme.foreground} />
        </TouchableOpacity>
        <Text style={[s.h1, { color: theme.foreground }]}>{t('fleetCode.title', { defaultValue: 'Join a fleet' })}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 14 }}>
        <Text style={[s.intro, { color: theme.muted }]}>
          {t('fleetCode.intro', { defaultValue: 'Give this code to your fleet owner. They enter it in their Runserv fleet portal, check it is you, and link you to a vehicle.' })}
        </Text>

        {issued ? (
          <View style={[s.codeBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text selectable style={[s.code, { color: theme.foreground }]} accessibilityLabel={issued.code.split('').join(' ')}>{issued.code}</Text>
            <Text style={[s.expiry, { color: theme.hint }]}>{t('fleetCode.expires', { when, defaultValue: `Valid until ${when}. It works once.` })}</Text>
            <TouchableOpacity onPress={share} style={[s.btn, { backgroundColor: theme.accent }]} accessibilityRole="button">
              <Ionicons name="share-outline" size={18} color={theme.accentFg} />
              <Text style={[s.btnTxt, { color: theme.accentFg }]}>{t('fleetCode.share', { defaultValue: 'Share code' })}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={getCode} disabled={busy} style={s.linkBtn} accessibilityRole="button">
              <Text style={[s.linkTxt, { color: theme.muted }]}>{busy ? '…' : t('fleetCode.newCode', { defaultValue: 'Get a new code' })}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity onPress={getCode} disabled={busy} style={[s.btn, { backgroundColor: theme.accent, opacity: busy ? 0.7 : 1 }]} accessibilityRole="button">
            {busy ? <ActivityIndicator color={theme.accentFg} /> : <Ionicons name="key-outline" size={18} color={theme.accentFg} />}
            <Text style={[s.btnTxt, { color: theme.accentFg }]}>{t('fleetCode.getCode', { defaultValue: 'Get my code' })}</Text>
          </TouchableOpacity>
        )}

        {!!error && (
          <View style={[s.err, { borderColor: RED + '55', backgroundColor: RED + '10' }]} accessibilityRole="alert">
            <Ionicons name="alert-circle" size={18} color={RED} />
            <Text style={[s.errTxt, { color: theme.foreground }]}>{error}</Text>
          </View>
        )}

        <View style={[s.note, { borderColor: theme.border }]}>
          <Text style={[s.noteTxt, { color: theme.muted }]}>{t('fleetCode.onlyOnce', { defaultValue: 'Only give this code to your own fleet owner. Anyone who has it can link you to their fleet until it expires, so do not post it publicly.' })}</Text>
          <Text style={[s.noteTxt, { color: theme.muted, marginTop: 8 }]}>{t('fleetCode.afterLinking', { defaultValue: "Once you are linked, trips and deliveries on the fleet's vehicle are paid to your fleet, not to your Runserv wallet. Your fleet pays you under your own agreement with them." })}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  h1: { fontSize: 18, fontWeight: '800' },
  intro: { fontSize: 14, lineHeight: 20 },
  codeBox: { borderWidth: 1, borderRadius: 20, padding: 20, alignItems: 'center', gap: 10 },
  code: { fontSize: 38, fontWeight: '900', letterSpacing: 4, fontVariant: ['tabular-nums'] },
  expiry: { fontSize: 12 },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 999, height: 50, paddingHorizontal: 24, alignSelf: 'stretch' },
  btnTxt: { fontSize: 15, fontWeight: '800' },
  linkBtn: { paddingVertical: 8 },
  linkTxt: { fontSize: 13, fontWeight: '700' },
  err: { flexDirection: 'row', gap: 10, alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 12 },
  errTxt: { flex: 1, fontSize: 13, lineHeight: 18 },
  note: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 12 },
  noteTxt: { fontSize: 12, lineHeight: 17 },
});
