// mobile/src/screens/Travel/TravelPhotosScreen.js
// Recap gallery for one event. People who went can add photos; Runserv approves them before everyone sees them.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, ActivityIndicator, Image, Alert, Dimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI, uploadAPI } from '../../services/api';

const W = (Dimensions.get('window').width - 20 * 2 - 8) / 2;

export default function TravelPhotosScreen({ navigation, route }) {
  const { eventId, title: eventTitle, canAdd } = route.params;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const load = useCallback(() => travelAPI.photos(eventId).then((r) => setList(r?.data?.photos || [])).catch(() => setList([])), [eventId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const add = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert(title, t('travel.photoPerm', { defaultValue: 'Allow access to your photos to add one.' })); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
      if (res.canceled) return;
      setBusy(true);
      const up = await uploadAPI.uploadProfileImage(res.assets[0]);
      const url = up?.data?.url || up?.url || up?.data?.secure_url;
      if (!url) throw new Error('The upload did not finish. Try again.');
      await travelAPI.addPhoto(eventId, { url });
      await load();
      Alert.alert(title, t('travel.photoSent', { defaultValue: 'Thanks. Your photo will show for everyone once we have checked it.' }));
    } catch (x) { Alert.alert(title, x?.message || 'Could not add the photo.'); } finally { setBusy(false); }
  };
  const remove = (p) => Alert.alert(title, t('travel.removePhoto', { defaultValue: 'Remove this photo?' }), [{ text: t('travel.no', { defaultValue: 'No' }), style: 'cancel' }, { text: t('travel.remove', { defaultValue: 'Remove' }), style: 'destructive', onPress: async () => { try { await travelAPI.removePhoto(p.id); await load(); } catch (x) { Alert.alert(title, x?.message || 'Could not remove it.'); } } }]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800', flex: 1, textAlign: 'center' }} numberOfLines={1}>{eventTitle || t('travel.photos', { defaultValue: 'Photos' })}</Text>
        {canAdd ? <TouchableOpacity disabled={busy} onPress={add} hitSlop={12}>{busy ? <ActivityIndicator color={theme.accent} /> : <Ionicons name="add-circle" size={28} color={theme.accent} />}</TouchableOpacity> : <View style={{ width: 26 }} />}
      </View>
      {list === null ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} /> : (
        <FlatList data={list} numColumns={2} keyExtractor={(p) => p.id} columnWrapperStyle={{ gap: 8 }} contentContainerStyle={{ padding: 20, gap: 8, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={<Text style={{ color: theme.hint, textAlign: 'center', marginTop: 40 }}>{t('travel.noPhotos', { defaultValue: 'No photos yet.' })}</Text>}
          renderItem={({ item: p }) => (
            <TouchableOpacity activeOpacity={p.mine ? 0.7 : 1} onLongPress={p.mine ? () => remove(p) : undefined}>
              <Image source={{ uri: p.url }} style={{ width: W, height: W, borderRadius: 12, backgroundColor: theme.border }} />
              {p.status === 'PENDING' && <View style={s.badge}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{t('travel.checking', { defaultValue: 'Being checked' })}</Text></View>}
            </TouchableOpacity>)} />)}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  badge: { position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
});
