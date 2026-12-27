// mobile/src/screens/Travel/TravelIdeasScreen.js
// "Where next?": trips we are thinking about. One tap to vote for the ones you would book.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, ActivityIndicator, Image, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';

export default function TravelIdeasScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState(null);
  useFocusEffect(useCallback(() => { travelAPI.ideas().then((r) => setList(r?.data?.ideas || [])).catch(() => setList([])); }, []));
  const vote = async (i) => { try { const r = await travelAPI.vote(i.id, !i.voted); setList(r?.data?.ideas || list); } catch (x) { Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), x?.message || 'Could not save your vote.'); } };
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{t('travel.whereNext', { defaultValue: 'Where next?' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {list === null ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} /> : (
        <FlatList data={list} keyExtractor={(i) => i.id} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={<Text style={{ color: theme.hint, textAlign: 'center', marginTop: 40 }}>{t('travel.noIdeas', { defaultValue: 'No ideas to vote on right now.' })}</Text>}
          ListHeaderComponent={<Text style={{ color: theme.hint, marginBottom: 4 }}>{t('travel.ideasSub', { defaultValue: 'Vote for the trips you would book. The most wanted ones become real trips.' })}</Text>}
          renderItem={({ item: i }) => (
            <View style={[s.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
              {!!i.coverUrl && <Image source={{ uri: i.coverUrl }} style={{ width: '100%', height: 140 }} resizeMode="cover" />}
              <View style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}><Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }}>{i.title}</Text>{!!i.description && <Text style={{ color: theme.hint, marginTop: 2 }}>{i.description}</Text>}</View>
                <TouchableOpacity onPress={() => vote(i)} style={[s.vote, { borderColor: i.voted ? theme.accent : theme.border, backgroundColor: i.voted ? theme.accent : 'transparent' }]}>
                  <Ionicons name={i.voted ? 'heart' : 'heart-outline'} size={20} color={i.voted ? '#fff' : theme.foreground} />
                  <Text style={{ color: i.voted ? '#fff' : theme.foreground, fontWeight: '800' }}>{i.votes}</Text>
                </TouchableOpacity>
              </View>
            </View>)} />)}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  vote: { alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, minWidth: 56 },
});
