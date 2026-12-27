// mobile/src/screens/TagAlong/WomenVerifyScreen.js
// A woman proves it once with a selfie that Runserv staff review. Then she can book and offer women-only Tag along trips.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert, ActivityIndicator, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI, uploadAPI } from '../../services/api';

export default function WomenVerifyScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [st, setSt] = useState(null);
  const [selfie, setSelfie] = useState(null);   // { ref, uri }
  const [idPhoto, setIdPhoto] = useState(null);   // { ref, uri }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { tagAPI.women().then((r) => setSt(r?.data || {})).catch((e) => Alert.alert('', e?.message || 'Could not load.')); }, []);
  useFocusEffect(load);
  const title = t('tag.title', { defaultValue: 'Tag along' });

  const take = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('', t('tag.permission', { defaultValue: 'Please allow access to continue.' })); return; }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8, cameraType: ImagePicker.CameraType.front });
    if (res.canceled) return;
    const asset = res.assets[0];
    setBusy(true);
    try { const ref = await uploadAPI.uploadTagFile(asset, 'runserv/tag/selfies'); setSelfie({ ref, uri: asset.uri }); }
    catch (e) { Alert.alert('', e?.message || 'Upload failed. Please try again.'); }
    finally { setBusy(false); }
  };
  const takeId = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('', t('tag.permission', { defaultValue: 'Please allow access to continue.' })); return; }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
    if (res.canceled) return;
    const asset = res.assets[0];
    setBusy(true);
    try { const ref = await uploadAPI.uploadTagFile(asset, 'runserv/tag/ids'); setIdPhoto({ ref, uri: asset.uri }); }
    catch (e) { Alert.alert('', e?.message || 'Upload failed. Please try again.'); }
    finally { setBusy(false); }
  };
  const send = async () => {
    setBusy(true);
    try { await tagAPI.verifyWomen(selfie.ref, idPhoto.ref); setSelfie(null); setIdPhoto(null); load(); }
    catch (e) { Alert.alert(title, e?.message || 'Could not send your selfie.'); }
    finally { setBusy(false); }
  };

  const status = st?.status;
  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.womenTitle', { defaultValue: 'Women-only trips' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
        {!st && <ActivityIndicator color={theme.accent} />}
        {st && !st.enabled && <Text style={{ color: theme.hint }}>{t('tag.womenSoon', { defaultValue: 'Women-only trips are not available yet.' })}</Text>}
        {st?.enabled && status === 'VERIFIED' && (<>
          <View style={[s.badge, { backgroundColor: '#C2418F22' }]}><Ionicons name="shield-checkmark" size={22} color="#C2418F" /><Text style={{ color: '#C2418F', fontWeight: '800', marginLeft: 8 }}>{t('tag.womenVerified', { defaultValue: 'You are verified' })}</Text></View>
          <Text style={{ color: theme.hint, marginTop: 12 }}>{t('tag.womenVerifiedHelp', { defaultValue: 'You can see and book women-only trips. If you are a host, you can mark a route as women only when you add it.' })}</Text>
        </>)}
        {st?.enabled && status === 'PENDING' && <Text style={{ color: theme.foreground }}>{t('tag.womenPending', { defaultValue: 'We are reviewing your selfie. You will get a notification once it is decided.' })}</Text>}
        {st?.enabled && (!status || status === 'REJECTED') && (<>
          <Text style={{ color: theme.foreground, fontSize: 16, lineHeight: 23 }}>{t('tag.womenIntro', { defaultValue: 'Women-only trips are for women riders and women drivers. To keep them safe, we check a selfie once. We also check a photo ID that shows your face (National ID, passport, driving licence or voter card). A Runserv team member looks at both. They are stored privately and never shown to riders or drivers.' })}</Text>
          {status === 'REJECTED' && !!st.note && <Text style={{ color: '#E05555', marginTop: 12 }}>{t('tag.womenDeclined', { defaultValue: 'Not approved:' })} {st.note}</Text>}
          <Text style={{ color: theme.hint, marginTop: 12 }}>{t('tag.womenTips', { defaultValue: 'Take both now with the camera. Face clearly visible, ID text readable, good light, no sunglasses or filters.' })}</Text>
          {selfie && <Image source={{ uri: selfie.uri }} style={{ width: 160, height: 160, borderRadius: 80, alignSelf: 'center', marginTop: 16 }} />}
          <TouchableOpacity disabled={busy} onPress={take} style={[s.btn, { backgroundColor: selfie ? 'transparent' : theme.accent, borderWidth: selfie ? 1 : 0, borderColor: theme.accent, marginTop: 20 }]}>
            {busy && !selfie ? <ActivityIndicator color="#fff" /> : <Text style={{ color: selfie ? theme.accent : '#fff', fontWeight: '800' }}>{selfie ? t('tag.retake', { defaultValue: 'Take it again' }) : t('tag.takeSelfie', { defaultValue: 'Take a selfie' })}</Text>}
          </TouchableOpacity>
          {selfie && <>
            {idPhoto && <Image source={{ uri: idPhoto.uri }} style={{ width: 200, height: 130, borderRadius: 10, alignSelf: 'center', marginTop: 16 }} />}
            <TouchableOpacity disabled={busy} onPress={takeId} style={[s.btn, { backgroundColor: idPhoto ? 'transparent' : theme.accent, borderWidth: idPhoto ? 1 : 0, borderColor: theme.accent, marginTop: 14 }]}><Text style={{ color: idPhoto ? theme.accent : '#fff', fontWeight: '800' }}>{idPhoto ? t('tag.retakeId', { defaultValue: 'Take the ID photo again' }) : t('tag.takeId', { defaultValue: 'Photo your ID (face visible)' })}</Text></TouchableOpacity>
          </>}
          {selfie && idPhoto && <TouchableOpacity disabled={busy} onPress={send} style={[s.btn, { backgroundColor: theme.accent, marginTop: 10, opacity: busy ? 0.6 : 1 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.sendForReview', { defaultValue: 'Send for review' })}</Text>}</TouchableOpacity>}
        </>)}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  badge: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 14 },
  btn: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
});
