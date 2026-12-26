// mobile/src/screens/TagAlong/BecomeHostScreen.js
// Host application: ID, selfie, driver's licence, car details and photos. ID, selfie and licence are stored privately.
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, ActivityIndicator, Image, KeyboardAvoidingView, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI, uploadAPI } from '../../services/api';

const DOCS = [
  { key: 'idDocUrl',      folder: 'runserv/tag/ids',     label: 'Photo of your ID', hint: 'National ID, passport or voter card', camera: 'either' },
  { key: 'selfieUrl',     folder: 'runserv/tag/selfies', label: 'A selfie',         hint: 'Face clearly visible, no sunglasses', camera: 'front' },
  { key: 'licenceDocUrl', folder: 'runserv/tag/licence', label: 'Driver\'s licence', hint: 'The front, all text readable',      camera: 'either' },
];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function BecomeHostScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [f, setF] = useState({ licenceNumber: '', licenceExpiry: '', plate: '', make: '', model: '', colour: '', year: '', seatsOffered: '3' });
  const [docs, setDocs] = useState({});            // key -> { ref, uri }
  const [photos, setPhotos] = useState([]);        // [{ url, uri }]
  const [busyKey, setBusyKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  const pick = async (front, cameraOk) => {
    const useCamera = await new Promise((resolve) => {
      if (front) return resolve(true);
      if (!cameraOk) return resolve(false);
      Alert.alert(t('tag.photoFrom', { defaultValue: 'Add photo' }), undefined, [
        { text: t('tag.camera', { defaultValue: 'Take a photo' }), onPress: () => resolve(true) },
        { text: t('tag.library', { defaultValue: 'Choose from gallery' }), onPress: () => resolve(false) },
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel', onPress: () => resolve(null) },
      ], { onDismiss: () => resolve(null) });
    });
    if (useCamera === null) return null;
    const perm = useCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('', t('tag.permission', { defaultValue: 'Please allow access to continue.' })); return null; }
    const opts = { mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8, ...(front && { cameraType: ImagePicker.CameraType.front }) };
    const res = useCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    return res.canceled ? null : res.assets[0];
  };

  const addDoc = async (d) => {
    const asset = await pick(d.camera === 'front', true);
    if (!asset) return;
    setBusyKey(d.key);
    try { const ref = await uploadAPI.uploadTagFile(asset, d.folder); setDocs((p) => ({ ...p, [d.key]: { ref, uri: asset.uri } })); setErrors((e) => ({ ...e, [d.key]: undefined })); }
    catch (e) { Alert.alert('', e?.message || t('tag.uploadFailed', { defaultValue: 'Upload failed. Please try again.' })); }
    finally { setBusyKey(null); }
  };
  const addCarPhoto = async () => {
    if (photos.length >= 4) return;
    const asset = await pick(false, true);
    if (!asset) return;
    setBusyKey('car');
    try { const url = await uploadAPI.uploadTagFile(asset, 'runserv/tag/vehicles'); setPhotos((p) => [...p, { url, uri: asset.uri }]); setErrors((e) => ({ ...e, 'vehicle.photoUrls': undefined })); }
    catch (e) { Alert.alert('', e?.message || 'Upload failed. Please try again.'); }
    finally { setBusyKey(null); }
  };

  const submit = async () => {
    const local = {};
    if (f.licenceNumber.trim().length < 5) local.licenceNumber = t('tag.errLicence', { defaultValue: 'Enter your licence number.' });
    if (!isDate(f.licenceExpiry)) local.licenceExpiry = t('tag.errDate', { defaultValue: 'Use the format YYYY-MM-DD.' });
    DOCS.forEach((d) => { if (!docs[d.key]) local[d.key] = t('tag.errDoc', { defaultValue: 'Required.' }); });
    if (!photos.length) local['vehicle.photoUrls'] = t('tag.errCarPhoto', { defaultValue: 'Add at least one photo of the car.' });
    if (Object.keys(local).length) { setErrors(local); return; }
    setSaving(true); setErrors({});
    try {
      await tagAPI.hostApply({
        licenceNumber: f.licenceNumber, licenceExpiry: f.licenceExpiry,
        idDocUrl: docs.idDocUrl.ref, selfieUrl: docs.selfieUrl.ref, licenceDocUrl: docs.licenceDocUrl.ref,
        vehicle: { plate: f.plate, make: f.make, model: f.model, colour: f.colour, year: f.year || null, seatsOffered: Number(f.seatsOffered), photoUrls: photos.map((p) => p.url) },
      });
      Alert.alert(t('tag.sentTitle', { defaultValue: 'Application sent' }), t('tag.sentBody', { defaultValue: 'We will review it and notify you.' }), [{ text: 'OK', onPress: () => navigation.goBack() }]);
    } catch (e) {
      if (e?.code === 'TAG_TERMS_REQUIRED') { navigation.navigate('TagTerms', { role: 'HOST' }); return; }
      if (e?.details?.fields) setErrors(e.details.fields);
      Alert.alert('', e?.message || t('tag.applyFailed', { defaultValue: 'Could not send your application.' }));
    } finally { setSaving(false); }
  };

  const input = (key, label, props = {}) => (
    <View style={{ marginBottom: 12 }}>
      <Text style={[s.label, { color: theme.hint }]}>{label}</Text>
      <TextInput value={f[key]} onChangeText={set(key)} placeholderTextColor={theme.hint}
        style={[s.input, { color: theme.foreground, borderColor: errors[`vehicle.${key}`] || errors[key] ? '#E05555' : theme.border, backgroundColor: theme.card }]} {...props} />
      {!!(errors[`vehicle.${key}`] || errors[key]) && <Text style={s.err}>{errors[`vehicle.${key}`] || errors[key]}</Text>}
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.becomeHost', { defaultValue: 'Become a host' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        <Text style={[s.sec, { color: theme.foreground }]}>{t('tag.secYou', { defaultValue: 'You' })}</Text>
        {input('licenceNumber', t('tag.licenceNumber', { defaultValue: 'Driver\'s licence number' }), { autoCapitalize: 'characters' })}
        {input('licenceExpiry', t('tag.licenceExpiry', { defaultValue: 'Licence expiry (YYYY-MM-DD)' }), { keyboardType: 'numbers-and-punctuation', maxLength: 10, placeholder: '2028-05-31' })}
        {DOCS.map((d) => (
          <TouchableOpacity key={d.key} style={[s.doc, { borderColor: errors[d.key] ? '#E05555' : theme.border, backgroundColor: theme.card }]} onPress={() => addDoc(d)} disabled={busyKey === d.key}>
            {docs[d.key] ? <Image source={{ uri: docs[d.key].uri }} style={s.thumb} /> : <View style={[s.thumb, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background }]}><Ionicons name="camera-outline" size={22} color={theme.hint} /></View>}
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.foreground, fontWeight: '700' }}>{d.label}</Text>
              <Text style={{ color: errors[d.key] ? '#E05555' : theme.hint, fontSize: 12 }}>{errors[d.key] || (docs[d.key] ? t('tag.tapToChange', { defaultValue: 'Added. Tap to change.' }) : d.hint)}</Text>
            </View>
            {busyKey === d.key ? <ActivityIndicator color={theme.accent} /> : docs[d.key] ? <Ionicons name="checkmark-circle" size={22} color="#2EBD6B" /> : null}
          </TouchableOpacity>
        ))}

        <Text style={[s.sec, { color: theme.foreground, marginTop: 14 }]}>{t('tag.secCar', { defaultValue: 'Your car' })}</Text>
        {input('plate', t('tag.plate', { defaultValue: 'Plate number' }), { autoCapitalize: 'characters' })}
        {input('make', t('tag.make', { defaultValue: 'Make (for example Toyota)' }))}
        {input('model', t('tag.model', { defaultValue: 'Model (for example Corolla)' }))}
        {input('colour', t('tag.colour', { defaultValue: 'Colour' }))}
        {input('year', t('tag.year', { defaultValue: 'Year (optional)' }), { keyboardType: 'number-pad', maxLength: 4 })}
        {input('seatsOffered', t('tag.seats', { defaultValue: 'Seats you can offer (not counting yours)' }), { keyboardType: 'number-pad', maxLength: 1 })}
        <Text style={[s.label, { color: theme.hint }]}>{t('tag.carPhotos', { defaultValue: 'Photos of the car (1 to 4)' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 6 }}>
          {photos.map((p) => <Image key={p.url} source={{ uri: p.uri }} style={s.car} />)}
          {photos.length < 4 && (
            <TouchableOpacity style={[s.car, { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: errors['vehicle.photoUrls'] ? '#E05555' : theme.border, backgroundColor: theme.card }]} onPress={addCarPhoto} disabled={busyKey === 'car'}>
              {busyKey === 'car' ? <ActivityIndicator color={theme.accent} /> : <Ionicons name="add" size={28} color={theme.hint} />}
            </TouchableOpacity>
          )}
        </View>
        {!!errors['vehicle.photoUrls'] && <Text style={s.err}>{errors['vehicle.photoUrls']}</Text>}

        <Text style={{ color: theme.hint, fontSize: 12, marginVertical: 14 }}>{t('tag.privacyNote', { defaultValue: 'Your ID, selfie and licence are stored privately and only checked by Runserv staff.' })}</Text>
        <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent, opacity: saving || busyKey ? 0.6 : 1 }]} onPress={submit} disabled={saving || !!busyKey}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('tag.submit', { defaultValue: 'Send for review' })}</Text>}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  sec: { fontSize: 16, fontWeight: '800', marginBottom: 10 },
  label: { fontSize: 12, marginBottom: 4, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 14, height: 48, paddingHorizontal: 14, fontSize: 16 },
  err: { color: '#E05555', fontSize: 12, marginTop: 4 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 10, marginBottom: 10 },
  thumb: { width: 52, height: 52, borderRadius: 10 },
  car: { width: 84, height: 64, borderRadius: 10 },
  btn: { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
