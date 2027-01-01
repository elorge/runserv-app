// mobile/src/components/pin/PinHost.js
// Mounted once (App.js). Shows the PIN prompts that utils/pinFlow asks for:
//   askTxnPin    - enter the 4-digit transaction PIN
//   createTxnPin - first-time setup (new PIN, repeat, then approve with password or an emailed code)
//   manage(kind) - Profile: set / change / remove the 'login' or 'transaction' PIN
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { pinAPI } from '../../services/api';
import { registerPinHost } from '../../utils/pinFlow';
import { markLoginPinOn, markLoginPinOff } from '../../utils/pinDevice';
import PinPad from './PinPad';

const LEN = { login: 6, transaction: 4 };
const msgOf = (e, fallback) => e?.message || fallback;

function Sheet({ children, onClose, theme }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: 'center', paddingBottom: 12 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── ask for an existing transaction PIN ──
function AskPin({ wrong, attemptsLeft, onDone, onForgot }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const [reset, setReset] = useState(0);
  useEffect(() => { if (wrong) setReset((n) => n + 1); }, [wrong]);
  return (
    <Sheet theme={theme} onClose={() => onDone(null)}>
      <Text style={[s.title, { color: theme.foreground }]}>{t('pin.enterTxnTitle', { defaultValue: 'Enter your transaction PIN' })}</Text>
      <Text style={[s.sub, { color: wrong ? '#E05555' : theme.hint }]}>
        {wrong
          ? (attemptsLeft != null ? t('pin.wrongLeft', { defaultValue: 'Wrong PIN. {{n}} tries left.', n: attemptsLeft }) : t('pin.wrong', { defaultValue: 'Wrong PIN.' }))
          : t('pin.enterTxnSub', { defaultValue: 'Your 4-digit PIN approves this payment.' })}
      </Text>
      <PinPad length={4} resetKey={reset} error={wrong} onComplete={(p) => onDone(p)} />
      <TouchableOpacity onPress={onForgot} style={s.link}><Text style={{ color: theme.accent, fontWeight: '600' }}>{t('pin.forgot', { defaultValue: 'Forgot PIN?' })}</Text></TouchableOpacity>
      <TouchableOpacity onPress={() => onDone(null)} style={s.link}><Text style={{ color: theme.hint }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Text></TouchableOpacity>
    </Sheet>
  );
}

// ── set / change / remove / forgot, one small state machine ──
// mode: 'set' (no PIN yet or forgot), 'change' (needs current PIN), 'remove' (needs current PIN or password/code)
function PinFlow({ kind, mode: startMode, onFinish, onSaved }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const len = LEN[kind];
  const [mode, setMode] = useState(startMode);
  const [stage, setStage] = useState(startMode === 'set' ? 'new' : 'current');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [proof, setProof] = useState('password');   // 'password' | 'code'
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [tempToken, setTempToken] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [reset, setReset] = useState(0);
  const name = kind === 'login' ? t('pin.loginPin', { defaultValue: 'login PIN' }) : t('pin.txnPin', { defaultValue: 'transaction PIN' });

  const finish = async (ok) => {
    if (ok) {
      if (kind === 'login') { if (mode === 'remove') await markLoginPinOff(); else await markLoginPinOn(); }
    }
    onFinish(ok);
  };

  const submit = async (extra = {}) => {
    setBusy(true); setErr('');
    try {
      const body = { ...(mode !== 'remove' ? { pin: newPin } : {}), ...extra };
      if (mode === 'remove') await pinAPI.remove(kind, body); else await pinAPI.set(kind, body);
      if (onSaved && mode !== 'remove') onSaved(newPin);
      await finish(true);
      if (!onSaved) Alert.alert(t('pin.successTitle', { defaultValue: 'Success' }), mode === 'remove' ? t('pin.removed', { defaultValue: 'Your {{name}} has been removed.', name }) : t('pin.saved', { defaultValue: 'Your {{name}} is set.', name }));
    } catch (e) {
      setErr(msgOf(e, t('pin.failed', { defaultValue: 'Could not save. Please try again.' })));
      // A wrong current PIN sends the user back to re-enter it; anything about the new PIN goes back to the first entry.
      if (/^PIN_(WRONG|LOCKED)/.test(e?.code || '')) { setStage('current'); setReset((n) => n + 1); }
      else if (/^PIN_(INVALID|TOO_WEAK|SAME)/.test(e?.code || '')) { setStage('new'); setNewPin(''); setReset((n) => n + 1); }
    } finally { setBusy(false); }
  };

  const sendCode = async () => {
    setBusy(true); setErr('');
    try { const r = await pinAPI.requestCode(); setTempToken(r?.data?.tempToken || null); setProof('code'); }
    catch (e) { setErr(msgOf(e, t('pin.codeFailed', { defaultValue: 'Could not send the code.' }))); }
    finally { setBusy(false); }
  };

  const onCurrent = (p) => { setCurrentPin(p); if (mode === 'remove') submit({ currentPin: p }); else setStage('new'); setReset((n) => n + 1); };
  const onNew = (p) => { setNewPin(p); setStage('confirm'); setReset((n) => n + 1); };
  const onConfirm = (p) => {
    if (p !== newPin) { setErr(t('pin.mismatch', { defaultValue: 'The PINs did not match. Start again.' })); setStage('new'); setNewPin(''); setReset((n) => n + 1); return; }
    setErr('');
    if (mode === 'change') submit({ currentPin }); else setStage('proof');
  };
  const forgot = () => { setErr(''); setMode(mode === 'remove' ? 'remove' : 'set'); setStage(mode === 'remove' ? 'proof' : 'new'); setReset((n) => n + 1); };

  const title = mode === 'remove' ? t('pin.removeTitle', { defaultValue: 'Remove {{name}}', name })
    : mode === 'change' ? t('pin.changeTitle', { defaultValue: 'Change {{name}}', name })
    : t('pin.setTitle', { defaultValue: 'Create your {{name}}', name });
  const sub = stage === 'current' ? t('pin.enterCurrent', { defaultValue: 'Enter your current PIN.' })
    : stage === 'new' ? t('pin.enterNew', { defaultValue: 'Choose a {{n}}-digit PIN. Avoid easy ones like 1234 or your birth year.', n: len })
    : stage === 'confirm' ? t('pin.repeat', { defaultValue: 'Enter it again to confirm.' })
    : proof === 'code' ? t('pin.codeSub', { defaultValue: 'Enter the code we emailed you.' })
    : t('pin.passwordSub', { defaultValue: 'Confirm it is you with your account password.' });

  return (
    <Sheet theme={theme} onClose={() => onFinish(false)}>
      <Text style={[s.title, { color: theme.foreground }]}>{title}</Text>
      <Text style={[s.sub, { color: theme.hint }]}>{sub}</Text>
      {!!err && <Text style={[s.err]}>{err}</Text>}

      {stage === 'current' && <PinPad length={kind === 'login' ? 6 : 4} resetKey={reset} disabled={busy} onComplete={onCurrent} />}
      {stage === 'new' && <PinPad length={len} resetKey={reset} onComplete={onNew} />}
      {stage === 'confirm' && <PinPad length={len} resetKey={reset} onComplete={onConfirm} />}

      {stage === 'proof' && (
        <View style={{ width: '100%' }}>
          {proof === 'password' ? (
            <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder={t('pin.password', { defaultValue: 'Password' })} placeholderTextColor={theme.hint}
              style={[s.input, { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.card }]} autoCapitalize="none" />
          ) : (
            <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={8} placeholder={t('pin.code', { defaultValue: 'Code from your email' })} placeholderTextColor={theme.hint}
              style={[s.input, { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.card }]} />
          )}
          <TouchableOpacity disabled={busy} style={[s.btn, { backgroundColor: theme.accent }]}
            onPress={() => submit(proof === 'password' ? { password } : { otp: { tempToken, code } })}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{mode === 'remove' ? t('pin.remove', { defaultValue: 'Remove PIN' }) : t('pin.save', { defaultValue: 'Save PIN' })}</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={proof === 'password' ? sendCode : () => setProof('password')} style={s.link} disabled={busy}>
            <Text style={{ color: theme.accent, fontWeight: '600', textAlign: 'center' }}>
              {proof === 'password' ? t('pin.useCode', { defaultValue: 'Email me a code instead (Google sign-in accounts)' }) : t('pin.usePassword', { defaultValue: 'Use my password instead' })}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {busy && stage !== 'proof' && <ActivityIndicator style={{ marginTop: 12 }} color={theme.accent} />}
      {stage === 'current' && <TouchableOpacity onPress={forgot} style={s.link}><Text style={{ color: theme.accent, fontWeight: '600' }}>{t('pin.forgot', { defaultValue: 'Forgot PIN?' })}</Text></TouchableOpacity>}
      <TouchableOpacity onPress={() => onFinish(false)} style={s.link}><Text style={{ color: theme.hint }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Text></TouchableOpacity>
    </Sheet>
  );
}

export default function PinHost() {
  const { t } = useTranslation();
  const [view, setView] = useState(null);          // { type:'ask'|'flow', ... }
  const resolver = useRef(null);
  const close = useCallback((value) => { setView(null); const r = resolver.current; resolver.current = null; if (r) r(value); }, []);

  useEffect(() => registerPinHost({
    askTxnPin: (o) => new Promise((resolve) => { resolver.current = resolve; setView({ type: 'ask', ...o }); }),
    // Setup returns the new PIN so the money action can go straight through with it.
    createTxnPin: () => new Promise((resolve) => {
      resolver.current = resolve;
      setView({ type: 'create' });
    }),
    manage: async (kind) => {
      let st = null;
      try { st = (await pinAPI.status())?.data ?? null; } catch (e) { Alert.alert('', msgOf(e, t('pin.failed', { defaultValue: 'Could not load. Please try again.' }))); return false; }
      const has = kind === 'login' ? st?.hasLoginPin : st?.hasTransactionPin;
      if (!has) return new Promise((resolve) => { resolver.current = resolve; setView({ type: 'flow', kind, mode: 'set' }); });
      return new Promise((resolve) => {
        Alert.alert(kind === 'login' ? t('pin.loginPin', { defaultValue: 'Login PIN' }) : t('pin.txnPin', { defaultValue: 'Transaction PIN' }), undefined, [
          { text: t('pin.change', { defaultValue: 'Change PIN' }), onPress: () => { resolver.current = resolve; setView({ type: 'flow', kind, mode: 'change' }); } },
          { text: t('pin.remove', { defaultValue: 'Remove PIN' }), style: 'destructive', onPress: () => { resolver.current = resolve; setView({ type: 'flow', kind, mode: 'remove' }); } },
          { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel', onPress: () => resolve(false) },
        ], { onDismiss: () => resolve(false) });
      });
    },
  }), [t]);

  if (!view) return null;
  if (view.type === 'ask') {
    return <AskPin wrong={view.wrong} attemptsLeft={view.attemptsLeft} onDone={(p) => close(p)}
      onForgot={() => setView({ type: 'flow', kind: 'transaction', mode: 'set', fromAsk: true })} />;
  }
  if (view.type === 'create') {
    // Setup that hands back the new PIN: a PinFlow in 'set' mode, then the caller retries with the PIN the user just chose.
    return <PinFlow kind="transaction" mode="set" onSaved={(pin) => { resolver.current && resolver.current(pin); resolver.current = null; }} onFinish={() => close(null)} />;
  }
  return <PinFlow kind={view.kind} mode={view.mode} onFinish={(ok) => close(view.fromAsk ? null : ok)} />;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, padding: 24, paddingBottom: 32, maxHeight: '92%' },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 6, textAlign: 'center' },
  sub:   { fontSize: 14, textAlign: 'center', marginBottom: 20 },
  err:   { color: '#E05555', fontSize: 13, textAlign: 'center', marginBottom: 12 },
  link:  { paddingVertical: 12 },
  input: { borderWidth: 1, borderRadius: 14, height: 50, paddingHorizontal: 14, fontSize: 16, marginBottom: 14, width: '100%' },
  btn:   { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnTxt:{ color: '#fff', fontWeight: '800', fontSize: 16 },
});
