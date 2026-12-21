// mobile/src/components/VerifyPhonePrompt.js
// A pop-up shown while SMS is on to people whose phone number is not verified yet. "Later" hides it until the app is opened again.
import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import AddPhoneScreen from '../screens/Auth/AddPhoneScreen';

export default function VerifyPhonePrompt() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [open, setOpen] = useState(true);
  const [verifying, setVerifying] = useState(false);
  if (!open) return null;

  if (verifying) {
    return (
      <Modal visible animationType="slide" onRequestClose={() => setVerifying(false)}>
        <AddPhoneScreen onClose={() => { setVerifying(false); setOpen(false); }} />
      </Modal>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={st.backdrop}>
        <View style={[st.card, { backgroundColor: theme.card ?? theme.background }]}>
          <View style={[st.icon, { backgroundColor: (theme.accent || '#0092F5') + '1F' }]}><Ionicons name="call" size={26} color={theme.accent || '#0092F5'} /></View>
          <Text style={[st.title, { color: theme.foreground }]}>{t('verifyPhone.title', 'Verify your phone number')}</Text>
          <Text style={[st.body, { color: theme.hint }]}>{t('verifyPhone.body', 'We will text you a code. It keeps your account safe and lets drivers and riders reach you.')}</Text>
          <TouchableOpacity onPress={() => setVerifying(true)} style={[st.btn, { backgroundColor: theme.accent || '#0092F5' }]}>
            <Text style={st.btnTxt}>{t('verifyPhone.verifyNow', 'Verify now')}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setOpen(false)}><Text style={[st.later, { color: theme.hint }]}>{t('verifyPhone.later', 'Later')}</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  card: { width: '100%', borderRadius: 24, padding: 24, alignItems: 'center' },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8, marginBottom: 20 },
  btn: { alignSelf: 'stretch', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  btnTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  later: { fontSize: 14, fontWeight: '600', marginTop: 16 },
});
