// mobile/src/components/wallet/BillTiles.js
//
// "Pay & recharge": airtime, data, electricity, TV, internet, education.
// Tiles are driven by the backend catalog (utils/billsCatalog.js). A category that is not live yet carries a "Soon" tag and
// opens a friendly sheet instead of a dead end; once the backend serves it, the same tile opens the BillPay screen.
// Nothing here says who fulfils the payment.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import SheetModal from '../SheetModal';

const H_PAD = 20;
const GAP = 10;
const COLS = 3;

export function BillTiles({ items, theme, onPress, soonLabel }) {
  const { width } = useWindowDimensions();
  const w = Math.floor((width - H_PAD * 2 - GAP * (COLS - 1)) / COLS);
  return (
    <View style={st.grid}>
      {items.map((it) => (
        <TouchableOpacity
          key={it.id} activeOpacity={0.85} onPress={() => onPress(it)}
          accessibilityRole="button" accessibilityLabel={it.live ? it.label : `${it.label}. ${soonLabel}`}
          style={[st.tile, { width: w, backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
        >
          <View style={[st.icon, { backgroundColor: it.tint + '1F' }]}>
            <Ionicons name={it.icon} size={21} color={it.tint} />
          </View>
          <Text style={[st.label, { color: theme.foreground }]} numberOfLines={1}>{it.label}</Text>
          {!it.live && (
            <View style={[st.soon, { backgroundColor: theme.pill, borderColor: theme.border }]}>
              <Text style={[st.soonTxt, { color: theme.hint }]}>{soonLabel}</Text>
            </View>
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Shown when a "Soon" tile is tapped. Short sheet, one button. */
export function SoonSheet({ item, onClose, theme, winH, topInset, title, body, cta }) {
  const open = !!item;
  const SHEET_H = 330;
  return (
    <SheetModal visible={open} onClose={onClose} theme={theme} topOffset={Math.max(20, winH - topInset - SHEET_H)}>
      {({ bottomPad, close }) => (
        <View style={[st.sheet, { paddingBottom: bottomPad }]}>
          {item ? (
            <>
              <View style={[st.sheetIcon, { backgroundColor: item.tint + '22' }]}>
                <Ionicons name={item.icon} size={30} color={item.tint} />
              </View>
              <Text style={[st.sheetTitle, { color: theme.foreground }]}>{title}</Text>
              <Text style={[st.sheetBody, { color: theme.muted }]}>{body}</Text>
              <TouchableOpacity
                onPress={close} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={cta}
                style={[st.cta, { backgroundColor: theme.accent, shadowColor: theme.accent }]}
              >
                <Text style={[st.ctaTxt, { color: theme.accentFg }]}>{cta}</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      )}
    </SheetModal>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderWidth: 1, borderRadius: 20, padding: 12, minHeight: 104, justifyContent: 'space-between' },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '800', marginTop: 10 },
  soon: { position: 'absolute', top: 10, right: 10, borderWidth: 1, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2 },
  soonTxt: { fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },

  sheet: { paddingHorizontal: 24, paddingTop: 8, alignItems: 'center' },
  sheetIcon: { width: 68, height: 68, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 20, fontWeight: '900', textAlign: 'center' },
  sheetBody: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8, marginBottom: 24 },
  cta: { alignSelf: 'stretch', height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 16, elevation: 8 },
  ctaTxt: { fontSize: 16, fontWeight: '800' },
});
