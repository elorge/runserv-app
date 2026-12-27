// mobile/src/screens/TagAlong/TagGrowthCards.js
// Two cards for the Tag along home: the rider's saved route alerts, and referral credit (share your code, or enter a friend's).
import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, Share } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import { money } from './tagFormat';

export default function TagGrowthCards({ cardStyle, navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const [alerts, setAlerts] = useState([]);
  const [ref, setRef] = useState(null);
  const [code, setCode] = useState('');
  const [women, setWomen] = useState(null);
  const [busy, setBusy] = useState(false);
  const title = t('tag.title', { defaultValue: 'Tag along' });

  const load = useCallback(() => {
    tagAPI.alerts().then((r) => setAlerts(r?.data?.alerts || [])).catch(() => {});
    tagAPI.women().then((r) => setWomen(r?.data || null)).catch(() => {});
    tagAPI.referral().then((r) => setRef(r?.data || null)).catch(() => {});
  }, []);
  useFocusEffect(load);

  const removeAlert = async (id) => { try { await tagAPI.deleteAlert(id); setAlerts((a) => a.filter((x) => x.id !== id)); } catch (e) { Alert.alert(title, e?.message || 'Could not remove this alert.'); } };
  const apply = async () => {
    setBusy(true);
    try { await tagAPI.applyReferral(code.trim()); setCode(''); Alert.alert(title, t('tag.refApplied', { defaultValue: 'Code added. You both get your credit after your first Tag along trip.' })); load(); }
    catch (e) { Alert.alert(title, e?.message || 'Could not use this code.'); }
    finally { setBusy(false); }
  };
  const shareCode = () => Share.share({ message: `Join me on Runserv Tag along. Use my code ${ref.code} when you sign up and we both get ${money(ref.amount, ref.currency)} credit after your first trip.` }).catch(() => {});

  return (
    <>
      {women?.enabled && (
        <View style={cardStyle}>
          <Text style={{ color: theme.foreground, fontSize: 17, fontWeight: '800', marginBottom: 6 }}>{t('tag.womenTitle', { defaultValue: 'Women-only trips' })}</Text>
          <Text style={{ color: theme.hint, marginBottom: 10 }}>{women.status === 'VERIFIED' ? t('tag.womenVerified', { defaultValue: 'You are verified' }) : women.status === 'PENDING' ? t('tag.womenPendingShort', { defaultValue: 'Your selfie is being reviewed.' }) : t('tag.womenCardIntro', { defaultValue: 'Riding or driving women only? Verify once with a selfie.' })}</Text>
          {women.status !== 'VERIFIED' && women.status !== 'PENDING' && <TouchableOpacity onPress={() => navigation.navigate('WomenVerify')} style={{ backgroundColor: theme.accent, borderRadius: 12, padding: 12, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.verifyNow', { defaultValue: 'Verify now' })}</Text></TouchableOpacity>}
        </View>
      )}
      {alerts.length > 0 && (
        <View style={cardStyle}>
          <Text style={{ color: theme.foreground, fontSize: 17, fontWeight: '800', marginBottom: 8 }}>{t('tag.myAlerts', { defaultValue: 'My route alerts' })}</Text>
          {alerts.map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
              <Text style={{ flex: 1, color: theme.foreground }}>{a.from.label} → {a.to.label}</Text>
              <TouchableOpacity onPress={() => removeAlert(a.id)} hitSlop={10}><Text style={{ color: '#E05555', fontWeight: '700' }}>{t('tag.remove', { defaultValue: 'Remove' })}</Text></TouchableOpacity>
            </View>))}
        </View>
      )}
      {ref?.enabled && (
        <View style={cardStyle}>
          <Text style={{ color: theme.foreground, fontSize: 17, fontWeight: '800', marginBottom: 6 }}>{t('tag.refTitle', { defaultValue: 'Invite a friend' })}</Text>
          <Text style={{ color: theme.hint, marginBottom: 10 }}>{t('tag.refIntro', { defaultValue: 'You both get' })} {money(ref.amount, ref.currency)} {t('tag.refAfter', { defaultValue: 'in your wallet after their first Tag along trip.' })}</Text>
          {!!ref.code && <TouchableOpacity onPress={shareCode} style={{ backgroundColor: theme.accent, borderRadius: 12, padding: 12, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.shareCode', { defaultValue: 'Share my code' })} {ref.code}</Text></TouchableOpacity>}
          {ref.invited > 0 && <Text style={{ color: theme.hint, marginTop: 8 }}>{ref.invited} {t('tag.invited', { defaultValue: 'invited' })}, {ref.rewarded} {t('tag.rewarded', { defaultValue: 'rewarded' })}</Text>}
          {!ref.appliedCode && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TextInput value={code} onChangeText={setCode} autoCapitalize="characters" placeholder={t('tag.haveCode', { defaultValue: 'Have a friend\'s code?' })} placeholderTextColor={theme.hint} style={{ flex: 1, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, color: theme.foreground }} />
              <TouchableOpacity disabled={busy || code.trim().length < 4} onPress={apply} style={{ borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: theme.accent, opacity: busy || code.trim().length < 4 ? 0.5 : 1 }}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.use', { defaultValue: 'Use' })}</Text></TouchableOpacity>
            </View>
          )}
          {ref.appliedCode && <Text style={{ color: theme.hint, marginTop: 10 }}>{ref.appliedStatus === 'REWARDED' ? t('tag.refPaid', { defaultValue: 'Your credit has been paid.' }) : t('tag.refWaiting', { defaultValue: 'Code added. Your credit arrives after your first trip.' })}</Text>}
        </View>
      )}
    </>
  );
}
