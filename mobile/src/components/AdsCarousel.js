// mobile/src/components/AdsCarousel.js — the sponsored-ads box on the customer Home screen.
//
//  * Full width, 2:1, swipeable, and it swipes on by itself (the seconds come from the server, set by staff).
//  * Always labelled "Sponsored" with the advertiser's name. A row of dots shows where you are.
//  * Renders NOTHING when there are no live ads, or if anything goes wrong: an ad is never worth breaking Home for.
//  * A tap is counted on Runserv's server first (POST /ads/:id/click); only then is the advertiser's link opened, and only
//    the link the server returns. The phone never holds an advertiser's address, and sends the advertiser nothing about you.
//  * Impressions are reported for the ad actually on screen, once an hour per ad at most.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, TouchableOpacity, FlatList, StyleSheet, Alert, Linking, AppState, AccessibilityInfo,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { adsAPI } from '../services/api';
import { isSafeOutboundUrl } from '../utils/offers';
import {
  cleanAds, rotationMs, nextIndex, clampIndex, shouldAutoAdvance, createImpressionLedger, isGoneError,
} from '../utils/adverts';

const VIEW_CONFIG = { viewAreaCoveragePercentThreshold: 60 };

export default function AdsCarousel({ theme, active = true, refreshKey = 0, inset = 16 }) {
  const { t } = useTranslation();
  const listRef = useRef(null);
  const ledger = useRef(createImpressionLedger()).current;
  const tapLock = useRef(false);

  const [ads, setAds] = useState([]);
  const [seconds, setSeconds] = useState(5);
  const [index, setIndex] = useState(0);
  const [boxW, setBoxW] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [reduceMotion, setReduceMotion] = useState(false);

  // ── Load (on mount, and again whenever Home refreshes) ─────────────────────
  useEffect(() => {
    let alive = true;
    adsAPI.list()
      .then((r) => {
        if (!alive) return;
        const d = r?.data ?? {};
        setAds(cleanAds(d.ads));
        setSeconds(d.rotationSeconds);
      })
      .catch(() => { /* an optional extra: keep what is already showing, or stay hidden */ });
    return () => { alive = false; };
  }, [refreshKey]);

  // ── Things that should pause the swiping ───────────────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { if (alive) setReduceMotion(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => setReduceMotion(!!v));
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  // The list can shrink (a refresh, or an ad withdrawn after a tap): never point past the end.
  useEffect(() => { if (index >= ads.length && ads.length > 0) setIndex(clampIndex(index, ads.length)); }, [ads.length, index]);

  const goTo = useCallback((i) => {
    setIndex(i);
    try { listRef.current?.scrollToIndex({ index: i, animated: true }); } catch { /* not laid out yet */ }
  }, []);

  // ── Auto-advance: one timer per slide, so a manual swipe restarts the count ─
  const auto = shouldAutoAdvance({ count: ads.length, dragging, screenActive: active, appActive, reduceMotion });
  useEffect(() => {
    if (!auto) return undefined;
    const id = setTimeout(() => goTo(nextIndex(index, ads.length)), rotationMs(seconds));
    return () => clearTimeout(id);
  }, [auto, index, ads.length, seconds, goTo]);

  // ── Impressions: the ad on screen right now ────────────────────────────────
  const shown = ads[index]?.id;
  useEffect(() => {
    if (!shown || !active || !appActive) return;
    const fresh = ledger.take([shown]);
    if (!fresh.length) return;
    adsAPI.impressions(fresh).catch(() => ledger.forget(fresh));
  }, [shown, active, appActive, ledger]);

  // ── Which slide is showing (works the same in left-to-right and right-to-left) ─
  const onViewable = useRef(({ viewableItems }) => {
    const first = viewableItems?.[0];
    if (first && typeof first.index === 'number') setIndex(first.index);
  }).current;

  // ── A tap: count it on our server, then open exactly the link we send back ──
  const open = async (ad) => {
    if (tapLock.current) return;
    tapLock.current = true;
    try {
      const res = await adsAPI.click(ad.id);
      const url = res?.data?.url;
      if (!isSafeOutboundUrl(url)) { Alert.alert(t('ads.linkProblemTitle'), t('ads.linkProblemBody')); return; }
      // Opens inside the app (in-app browser) so the customer stays in Runserv; falls back to the phone's browser.
      try { await WebBrowser.openBrowserAsync(url); }
      catch {
        try { await Linking.openURL(url); }
        catch { Alert.alert(t('ads.linkProblemTitle'), t('ads.linkProblemBody')); }
      }
    } catch (e) {
      if (isGoneError(e)) {
        setAds((cur) => cur.filter((a) => a.id !== ad.id));
        Alert.alert(t('ads.errorTitle'), t('ads.noLongerAvailable'));
      } else {
        Alert.alert(t('ads.errorTitle'), t('ads.errorBody'));
      }
    } finally { tapLock.current = false; }
  };

  if (ads.length === 0) return null;

  const slide = ({ item, index: i }) => {
    const cta = item.ctaLabel || t('ads.learnMore');
    const sponsored = item.advertiserName ? t('ads.sponsoredBy', { advertiser: item.advertiserName }) : t('ads.sponsored');
    return (
      <TouchableOpacity
        activeOpacity={0.92} onPress={() => open(item)} accessibilityRole="button"
        accessibilityLabel={`${t('ads.position', { current: i + 1, total: ads.length })}. ${sponsored}. ${item.title}${item.subtitle ? `. ${item.subtitle}` : ''}`}
        accessibilityHint={t('ads.hint')}
        style={{ width: boxW, height: boxW / 2, backgroundColor: '#1F2937' }}
      >
        <Image source={{ uri: item.imageUrl }} accessible={false} resizeMode="cover" style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.78)']} style={s.shade} pointerEvents="none" />
        <View style={s.tag} pointerEvents="none"><Text style={s.tagTxt} numberOfLines={1}>{sponsored}</Text></View>
        <View style={s.foot} pointerEvents="none">
          <View style={s.copy}>
            <Text style={s.title} numberOfLines={2}>{item.title}</Text>
            {!!item.subtitle && <Text style={s.sub} numberOfLines={1}>{item.subtitle}</Text>}
          </View>
          <View style={s.cta}><Text style={s.ctaTxt} numberOfLines={1}>{cta}</Text></View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ paddingHorizontal: inset, marginBottom: 14 }}>
      <View
        onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && w !== boxW) setBoxW(w); }}
        style={[s.box, { borderColor: theme.border, backgroundColor: theme.backgroundAlt, height: boxW ? boxW / 2 : undefined, aspectRatio: boxW ? undefined : 2 }]}
      >
        {boxW > 0 && (
          <FlatList
            ref={listRef} data={ads} keyExtractor={(a) => a.id} renderItem={slide}
            horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
            getItemLayout={(_d, i) => ({ length: boxW, offset: boxW * i, index: i })}
            onViewableItemsChanged={onViewable} viewabilityConfig={VIEW_CONFIG}
            onScrollBeginDrag={() => setDragging(true)}
            onScrollEndDrag={() => setDragging(false)}
            onMomentumScrollEnd={() => setDragging(false)}
            onScrollToIndexFailed={() => { /* a refresh changed the list mid-scroll */ }}
          />
        )}
      </View>
      {ads.length > 1 && (
        <View style={s.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {ads.map((a, i) => (
            <View key={a.id} style={[s.dot, i === index ? { width: 18, backgroundColor: theme.accent } : { width: 6, backgroundColor: theme.border }]} />
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { width: '100%', borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  tag: { position: 'absolute', top: 12, left: 12, maxWidth: '75%', backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  tagTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  foot: { position: 'absolute', left: 14, right: 14, bottom: 14, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  copy: { flex: 1, minWidth: 0 },
  title: { color: '#FFFFFF', fontSize: 17, lineHeight: 22, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.88)', fontSize: 12, marginTop: 2 },
  cta: { maxWidth: '40%', backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  ctaTxt: { color: '#111827', fontSize: 12, fontWeight: '800' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, marginTop: 8 },
  dot: { height: 6, borderRadius: 3 },
});
