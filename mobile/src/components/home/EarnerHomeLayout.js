// mobile/src/components/home/EarnerHomeLayout.js
// ONE Home layout for drivers and couriers (the redesign from the mockup). The two screens keep their own data and rules
// (going online, banners, the checklist, active job) and hand them to this layout, so the two homes cannot drift apart again.
//
//   header (greeting, verified badge, online switch)
//   banners          ← Road to online, rejected/pending, fleet standing, location sharing (passed in by each screen)
//   summary strip    ← today's earnings (or "Paid to your fleet"), trips, online since
//   compact map      ← only while online; tap to expand
//   incoming request ← Accept / Decline, See all
//   mode tab         ← drivers: Ride · couriers: Deliveries
//   active job       ← the existing active ride / delivery banner
//   stats            ← rating, completed, acceptance (completion for couriers)
//   wallet           ← balance, Top up, Withdraw
//   ads              ← the same sponsored carousel riders see
//   extras           ← vehicle / floor-price cards, then shortcuts
import React, { useEffect, useState } from 'react';
import { View, ScrollView, RefreshControl, StatusBar, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import MaintenanceBanner from '../MaintenanceBanner';
import AdsCarousel from '../AdsCarousel';
import { useCurrency } from '../../context/CurrencyContext';
import { greetingKey, formatClock, formatPercent, formatRating, ROLE_COURIER } from '../../utils/earnerHome';
import {
  HomeHeader, EarningsHero, CompactMap, RequestCard, ModeTab, StatsRow, WalletRow, QuickLinks, GREEN,
} from './EarnerHome';

const H_PAD = 16;
const TAB_H = 54;

export default function EarnerHomeLayout({
  role, navigation, user, theme, darkMode, insets,
  loading, refreshing, onRefresh,
  isApproved, badge,
  isOnline, toggling, onToggle,
  maintenance,
  today, walletBalance, onlineSince,
  stats, requests, requestsEnabled,
  banners, activeJob, extras, quickLinks,
  countryCenter,
  onSeeAll, onViewEarnings, onTopUp, onWithdraw, onProfile, onBell,
}) {
  const { t, i18n } = useTranslation();
  const { formatMoney } = useCurrency();
  const courier = role === ROLE_COURIER;

  // The ads reload whenever Home comes back into view or is pulled to refresh, and stop swiping while another screen is on top.
  const [adsTick, setAdsTick] = useState(0);
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const offFocus = navigation.addListener('focus', () => { setFocused(true); setAdsTick((n) => n + 1); });
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  useEffect(() => { if (refreshing) setAdsTick((n) => n + 1); }, [refreshing]);

  const hasMaintBanner = !!(maintenance?.isOn || maintenance?.isScheduled);
  const dash = '—';

  // Summary strip. A fleet driver's trips are paid to the fleet, so their "earnings" would read zero: say so instead.
  let earningsLabel = t('earnerHome.todaysEarnings');
  let earningsValue = loading ? dash : formatMoney(today.ownEarnings);
  let earningsNote = null;
  if (!loading && today.mode === 'fleet') { earningsLabel = t('earnerHome.paidToFleet'); earningsValue = formatMoney(today.fleetGross); }
  if (!loading && today.mode === 'mixed') earningsNote = t('earnerHome.fleetNote', { count: today.fleetTrips });

  const clock = isOnline && onlineSince ? formatClock(onlineSince, i18n.language) : null;
  const onlineLabel = clock ? t('earnerHome.onlineSince') : t('earnerHome.status');
  const onlineValue = isOnline ? (clock || t('earnerHome.online')) : t('earnerHome.offline');

  const first = requests.requests[0] ?? null;
  const greeting = t(`earnerHome.greeting_${greetingKey()}`);

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={darkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      {hasMaintBanner ? (
        <View style={{ paddingTop: insets.top }}>
          <MaintenanceBanner message={maintenance.message} endsAt={maintenance.endsAt} scheduled={maintenance.isScheduled} />
        </View>
      ) : null}
      <ScrollView
        showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: H_PAD, paddingTop: hasMaintBanner ? 12 : insets.top + 12, paddingBottom: insets.bottom + TAB_H + 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={GREEN} colors={[GREEN]} progressBackgroundColor={darkMode ? '#1C1C1E' : '#FFFFFF'} />}
      >
        <HomeHeader
          theme={theme} darkMode={darkMode} t={t} user={user} greeting={greeting} badge={badge} isApproved={isApproved}
          isOnline={isOnline} toggling={toggling} onToggle={onToggle} onBell={onBell} onProfile={onProfile}
        />

        {banners}

        <EarningsHero
          t={t}
          earningsLabel={earningsLabel} earningsValue={earningsValue} earningsNote={earningsNote}
          tripsLabel={courier ? t('earnerHome.deliveriesLabel') : t('earnerHome.trips')} tripsValue={loading ? dash : String(today.trips)}
          onlineLabel={onlineLabel} onlineValue={loading ? dash : onlineValue}
          onViewEarnings={onViewEarnings}
        />

        <CompactMap visible={isOnline} center={countryCenter} theme={theme} t={t} />

        <RequestCard
          t={t} theme={theme} request={first} count={requests.requests.length} offline={!requestsEnabled}
          busy={!!first && requests.busyId === first.id} formatMoney={formatMoney}
          onAccept={requests.onAccept} onDecline={requests.onDecline} onSeeAll={onSeeAll}
        />

        <ModeTab icon={courier ? 'cube-outline' : 'car-sport'} label={courier ? t('earnerHome.modeDeliveries') : t('earnerHome.modeRide')} theme={theme} darkMode={darkMode} />

        {activeJob}

        <StatsRow
          theme={theme}
          ratingLabel={t('earnerHome.rating')} ratingValue={loading ? dash : formatRating(stats.rating)}
          completedLabel={t('earnerHome.completed')} completedValue={loading ? dash : String(stats.completed ?? 0)}
          rateLabel={courier ? t('earnerHome.completion') : t('earnerHome.acceptance')} rateValue={loading || !isApproved ? dash : formatPercent(stats.rate)}
        />

        {!loading ? (
          <WalletRow theme={theme} t={t} balance={formatMoney(walletBalance ?? 0, { decimals: 2 })} onTopUp={onTopUp} onWithdraw={onWithdraw} />
        ) : null}

        {/* Sponsored ads: the same component and the same ads riders see. Renders nothing when no ad is live. */}
        <AdsCarousel theme={theme} active={focused} refreshKey={adsTick} inset={0} />

        {extras}
        <QuickLinks theme={theme} items={quickLinks} />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({ root: { flex: 1 } });
