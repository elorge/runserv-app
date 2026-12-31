// mobile/src/screens/Shared/NotificationsScreen.js
import { HeaderBackdrop, headerBox, onHeader, cardShadow } from '../../components/ui/RunservKit';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList,
  StatusBar, Animated, ActivityIndicator, Alert,
  RefreshControl, Platform, Dimensions,
} from 'react-native';
import { Ionicons }          from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme }          from '../../context/ThemeContext';
import { useCurrency }       from '../../context/CurrencyContext';
import { useAuth }           from '../../context/AuthContext';
import { useTranslation }    from 'react-i18next';
import i18n                  from '../../i18n';
import { notificationAPI }   from '../../services/api';
import { contentBottomPad } from '../../utils/layoutInsets';

const { width, height } = Dimensions.get('window');

// ─────────────────────────────────────────────────────────────────────────────
// Type → icon / color / navigation config
// ─────────────────────────────────────────────────────────────────────────────
const TYPE_CONFIG = {
  travel_plan_match: { icon: 'airplane-outline',       color: '#0092F5', labelKey: 'notifications.type_default',      nav: 'TravelEvent'       },
  // Rides
  ride_requested:   { icon: 'car-outline',             color: '#4E8DBD', labelKey: 'notifications.type_ride_requested',   nav: 'RideTracking'      },
  ride_accepted:    { icon: 'car-sport-outline',        color: '#FFB800', labelKey: 'notifications.type_ride_accepted',    nav: 'RideTracking'      },
  ride_arrived:     { icon: 'location-outline',         color: '#A78BFA', labelKey: 'notifications.type_ride_arrived',   nav: 'RideTracking'      },
  ride_started:     { icon: 'navigate-outline',         color: '#5DAA72', labelKey: 'notifications.type_ride_started',     nav: 'RideTracking'      },
  ride_completed:   { icon: 'checkmark-circle-outline', color: '#5DAA72', labelKey: 'notifications.type_ride_completed',   nav: 'History'           },
  ride_cancelled:   { icon: 'close-circle-outline',     color: '#E05555', labelKey: 'notifications.type_ride_cancelled',   nav: 'History'           },
  // Deliveries
  delivery_requested:  { icon: 'cube-outline',             color: '#4E8DBD', labelKey: 'notifications.type_delivery_requested', nav: 'DeliveryTracking'  },
  delivery_assigned:   { icon: 'bicycle-outline',          color: '#34D399', labelKey: 'notifications.type_delivery_assigned',   nav: 'DeliveryTracking'  },
  delivery_picked_up:  { icon: 'bag-outline',              color: '#FFB800', labelKey: 'notifications.type_delivery_picked_up',  nav: 'DeliveryTracking'  },
  delivery_in_transit: { icon: 'navigate-outline',         color: '#A78BFA', labelKey: 'notifications.type_delivery_in_transit',         nav: 'DeliveryTracking'  },
  delivery_completed:  { icon: 'checkmark-circle-outline', color: '#5DAA72', labelKey: 'notifications.type_delivery_completed',          nav: 'History'           },
  delivery_cancelled:  { icon: 'close-circle-outline',     color: '#E05555', labelKey: 'notifications.type_delivery_cancelled', nav: 'History'           },
  // Payments
  payment_received:  { icon: 'cash-outline',             color: '#5DAA72', labelKey: 'notifications.type_payment_received',  nav: null },
  payment_refunded:  { icon: 'refresh-circle-outline',   color: '#A78BFA', labelKey: 'notifications.type_payment_refunded',  nav: null },
  // Wallet
  wallet_credited:   { icon: 'arrow-down-circle-outline', color: '#5DAA72', labelKey: 'notifications.type_wallet_credited',  nav: null },
  wallet_debited:    { icon: 'arrow-up-circle-outline',   color: '#E05555', labelKey: 'notifications.type_wallet_debited',   nav: null },
  wallet_withdrawal: { icon: 'cash-outline',              color: '#FFB800', labelKey: 'notifications.type_wallet_withdrawal',       nav: null },
  // Account
  account_welcome:   { icon: 'happy-outline',            color: '#34D399', labelKey: 'notifications.type_account_welcome',          nav: null },
  account_verified:  { icon: 'shield-checkmark-outline', color: '#5DAA72', labelKey: 'notifications.type_account_verified',    nav: null },
  account_suspended: { icon: 'warning-outline',          color: '#E05555', labelKey: 'notifications.type_account_suspended', nav: null },
  password_reset:    { icon: 'lock-closed-outline',      color: '#FFB800', labelKey: 'notifications.type_password_reset',    nav: null },
  driver_approved:   { icon: 'shield-checkmark-outline', color: '#5DAA72', labelKey: 'notifications.type_driver_approved',   nav: null },
  partner_approved:  { icon: 'shield-checkmark-outline', color: '#34D399', labelKey: 'notifications.type_partner_approved',  nav: null },
  driver_rejected:   { icon: 'close-circle-outline',     color: '#E05555', labelKey: 'notifications.type_driver_rejected',  nav: null },
  profile_submitted: { icon: 'document-text-outline',    color: '#4E8DBD', labelKey: 'notifications.type_profile_submitted', nav: null },
  rating_received:   { icon: 'star-outline',             color: '#FFB800', labelKey: 'notifications.type_rating_received',        nav: null },
  // Fallback
  default:           { icon: 'notifications-outline',    color: '#4E8DBD', labelKey: 'notifications.type_default',      nav: null },
};

const getConfig = (type) => TYPE_CONFIG[type] ?? TYPE_CONFIG.default;
const getConfigLabel = (type) => i18n.t(getConfig(type).labelKey);

// ─────────────────────────────────────────────────────────────────────────────
// Helper: relative time
// ─────────────────────────────────────────────────────────────────────────────
const relativeTime = (dateStr) => {
  const now  = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60)     return i18n.t('notifications.justNow');
  if (diff < 3600)   return i18n.t('notifications.minutesAgo', { count: Math.floor(diff / 60) });
  if (diff < 86400)  return i18n.t('notifications.hoursAgo', { count: Math.floor(diff / 3600) });
  if (diff < 604800) return i18n.t('notifications.daysAgo', { count: Math.floor(diff / 86400) });
  return new Date(dateStr).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
};

// ─────────────────────────────────────────────────────────────────────────────
// NotificationCard
// ─────────────────────────────────────────────────────────────────────────────
const NotificationCard = ({ item, onPress, onDelete, theme }) => {
  const { formatMoney } = useCurrency();
  const { t } = useTranslation();
  const cfg     = getConfig(item.type);
  const slideX  = useRef(new Animated.Value(0)).current;
  const [expanded, setExpanded] = useState(false);

  const handlePress = () => {
    setExpanded(e => !e);
    onPress(item);
  };

  return (
    <Animated.View style={{ transform: [{ translateX: slideX }] }}>
      <TouchableOpacity
        style={[
          nc.card,
          {
            backgroundColor: item.isRead ? theme.backgroundAlt : cfg.color + '0D',
            borderColor:     item.isRead ? theme.border        : cfg.color + '40',
            ...cardShadow,
          },
        ]}
        onPress={handlePress}
        activeOpacity={0.82}
      >
        {/* Unread dot */}
        {!item.isRead && (
          <View style={[nc.unreadDot, { backgroundColor: cfg.color }]} />
        )}

        <View style={[nc.iconWrap, { backgroundColor: cfg.color + '18' }]}>
          <Ionicons name={cfg.icon} size={20} color={cfg.color} />
        </View>

        <View style={{ flex: 1 }}>
          <View style={nc.titleRow}>
            <Text
              style={[nc.title, { color: theme.foreground, fontWeight: item.isRead ? '600' : '800' }]}
              numberOfLines={1}
            >
              {item.title}
            </Text>
            <Text style={[nc.time, { color: theme.hint }]}>{relativeTime(item.createdAt)}</Text>
          </View>

          <Text
            style={[nc.message, { color: theme.hint }]}
            numberOfLines={expanded ? undefined : 2}
          >
            {item.message}
          </Text>

          {/* Expanded detail — shows data fields if available */}
          {expanded && item.data && Object.keys(item.data).length > 0 && (
            <View style={[nc.dataBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
              {Object.entries(item.data)
                .filter(([k, v]) => v && typeof v !== 'object' && k !== 'fareBreakdown')
                .map(([k, v]) => (
                  <View key={k} style={nc.dataRow}>
                    <Text style={[nc.dataKey, { color: theme.hint }]}>
                      {k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}
                    </Text>
                    <Text style={[nc.dataVal, { color: cfg.color }]}>
                      {typeof v === 'number' && k.toLowerCase().includes('amount')
                        ? formatMoney(v)
                        : String(v)}
                    </Text>
                  </View>
                ))
              }
            </View>
          )}

          {/* Type label + nav hint */}
          <View style={nc.footer}>
            <View style={[nc.typePill, { backgroundColor: cfg.color + '15' }]}>
              <Text style={[nc.typeLabel, { color: cfg.color }]}>{t(cfg.labelKey)}</Text>
            </View>
            {cfg.nav && (
              <View style={nc.navHint}>
                <Text style={[nc.navHintTxt, { color: theme.hint }]}>{t('notifications.tapToView')}</Text>
                <Ionicons name="chevron-forward" size={11} color={theme.hint} />
              </View>
            )}
          </View>
        </View>

        {/* Delete button */}
        <TouchableOpacity
          style={nc.deleteBtn}
          onPress={() => onDelete(item.id)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="trash-outline" size={14} color={theme.hint} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
};

const nc = StyleSheet.create({
  card:      { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 10, gap: 12 },
  unreadDot: { position: 'absolute', top: 14, right: 42, width: 7, height: 7, borderRadius: 4 },
  iconWrap:  { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', flexShrink: 0, marginTop: 2 },
  titleRow:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, gap: 8 },
  title:     { fontSize: 13, flex: 1 },
  time:      { fontSize: 10, fontWeight: '600', flexShrink: 0 },
  message:   { fontSize: 12, lineHeight: 18, marginBottom: 8 },
  dataBox:   { borderRadius: 10, borderWidth: 1, padding: 10, marginBottom: 8, gap: 5 },
  dataRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dataKey:   { fontSize: 11 },
  dataVal:   { fontSize: 11, fontWeight: '700' },
  footer:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typePill:  { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  typeLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  navHint:   { flexDirection: 'row', alignItems: 'center', gap: 2 },
  navHintTxt:{ fontSize: 10 },
  deleteBtn: { padding: 4, marginTop: 2, flexShrink: 0 },
});

// ─────────────────────────────────────────────────────────────────────────────
// MAIN SCREEN
// ─────────────────────────────────────────────────────────────────────────────
export default function NotificationsScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { user }        = useAuth();
  const { t }            = useTranslation();
  const insets          = useSafeAreaInsets();

  const [notifications, setNotifications] = useState([]);
  const [unreadCount,   setUnreadCount]   = useState(0);
  const [loading,       setLoading]       = useState(true);
  const [refreshing,    setRefreshing]    = useState(false);
  const [page,          setPage]          = useState(1);
  const [totalPages,    setTotalPages]    = useState(1);
  const [loadingMore,   setLoadingMore]   = useState(false);
  const [filter,        setFilter]        = useState('all'); // 'all' | 'unread'

  // KEY: measure the combined height of the sticky header + filter row so
  // the scroll area is always pixel-perfect — same pattern as ProfileScreen /
  // SupportScreen.
  const [topH, setTopH] = useState(120);

  const fadeA = useRef(new Animated.Value(0)).current;

  // KEY: bounded scroll area height — ProfileScreen/SupportScreen formula.
  // topH already includes insets.top (via paddingTop inside the header).
  const EXTRA_BOTTOM = Platform.OS === 'android' ? 16 : 0;
  const tabClear = contentBottomPad(insets, 24); // content scrolls under the floating tab bar and clears it
  const load = useCallback(async (reset = false) => {
    const p = reset ? 1 : page;
    if (!reset && p > totalPages) return;

    if (reset) setLoading(true);
    else       setLoadingMore(true);

    try {
      const res = await notificationAPI.getNotifications({
        page:       p,
        limit:      20,
        unreadOnly: filter === 'unread' ? 'true' : undefined,
      });
      const data = res?.data;
      const list = data?.notifications ?? [];

      setNotifications(prev => reset ? list : [...prev, ...list]);
      setUnreadCount(data?.unreadCount ?? 0);
      setTotalPages(data?.pagination?.pages ?? 1);
      if (reset) setPage(2);
      else       setPage(p + 1);
    } catch {}
    finally {
      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);
      Animated.timing(fadeA, { toValue: 1, duration: 400, useNativeDriver: true }).start();
    }
  }, [page, totalPages, filter]);

  useEffect(() => { load(true); }, [filter]);

  const onRefresh = () => { setRefreshing(true); load(true); };

  const handlePress = async (item) => {
    if (!item.isRead) {
      try {
        await notificationAPI.markAsRead(item.id);
        setNotifications(prev =>
          prev.map(n => n.id === item.id ? { ...n, isRead: true } : n)
        );
        setUnreadCount(c => Math.max(0, c - 1));
      } catch {}
    }

    const cfg  = getConfig(item.type);
    if (!cfg.nav) return;

    const data = item.data ?? {};
    const role = user?.role;

    switch (cfg.nav) {
      case 'TravelEvent':
        if (data.eventId) navigation.navigate('HistoryTab', { screen: 'TravelEvent', params: { id: data.eventId } });
        break;
      case 'RideTracking':
        if (data.rideId) {
          if (role === 'DRIVER') navigation.navigate('ActiveRide', { rideId: data.rideId });
          else                   navigation.navigate('RideTracking', { rideId: data.rideId });
        }
        break;
      case 'DeliveryTracking':
        if (data.deliveryId) {
          if (role === 'DELIVERY_PARTNER') navigation.navigate('ActiveDelivery', { deliveryId: data.deliveryId });
          else                             navigation.navigate('DeliveryTracking', { deliveryId: data.deliveryId });
        }
        break;
      case 'History':
        if      (role === 'DRIVER')           navigation.navigate('DriverHistory');
        else if (role === 'DELIVERY_PARTNER') navigation.navigate('PartnerHistory');
        else                                  navigation.navigate('HistoryTab', { screen: 'HistoryHome', });
        break;
      default:
        break;
    }
  };

  const handleDelete = async (id) => {
  Alert.alert(
    t('notifications.deleteTitle'),
    t('notifications.deleteMsg'),
    [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('deleteAccount.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await notificationAPI.deleteOne(id);
            setNotifications(prev => prev.filter(n => n.id !== id));
          } catch {}
        },
      },
    ]
  );
};

  const handleMarkAllRead = async () => {
    try {
      await notificationAPI.markAllAsRead();
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {}
  };

  const handleClearAll = () => {
    Alert.alert(
      t('notifications.clearAllTitle'),
      t('notifications.clearAllMsg'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('notifications.clearAllBtn'),
          style: 'destructive',
          onPress: async () => {
            try {
              await notificationAPI.clearAll();
              setNotifications([]);
              setUnreadCount(0);
            } catch {}
          },
        },
      ]
    );
  };

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* KEY: single onLayout wrapper measures header + filter row together.
           This gives us one accurate topH value for the scroll area — no SafeAreaView
           needed because paddingTop inside the header already absorbs insets.top. */}
      <View onLayout={e => setTopH(e.nativeEvent.layout.height)}>

        {/* ── Sticky header ──────────────────────────────────────────────── */}
        <View style={[s.header, {
          paddingTop:        insets.top + 14,
          ...headerBox(user?.role),
        }]}>
          <HeaderBackdrop role={user?.role} />
          <TouchableOpacity
            style={[s.backBtn, onHeader.btn]}
            onPress={() => navigation.goBack()}
            activeOpacity={0.85}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="arrow-back" size={18} color={onHeader.text} />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <Text style={[s.headerTitle, { color: onHeader.text }]}>{t('notifications.headerTitle')}</Text>
            {unreadCount > 0 && (
              <Text style={[s.headerSub, { color: onHeader.sub }]}>{t('notifications.unreadCount', { count: unreadCount })}</Text>
            )}
          </View>

          <View style={s.headerActions}>
            {unreadCount > 0 && (
              <TouchableOpacity
                style={[s.actionBtn, onHeader.btn]}
                onPress={handleMarkAllRead}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="checkmark-done-outline" size={16} color={onHeader.text} />
              </TouchableOpacity>
            )}
            {notifications.length > 0 && (
              <TouchableOpacity
                style={[s.actionBtn, onHeader.btn]}
                onPress={handleClearAll}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="trash-outline" size={16} color="#FFD6D6" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* ── Filter tabs ─────────────────────────────────────────────────── */}
        <View style={[s.filterRow, {
          backgroundColor: theme.background,
          borderBottomColor: theme.border,
        }]}>
          {[
            { key: 'all',    label: t('notifications.filterAll') },
            { key: 'unread', label: unreadCount > 0 ? t('notifications.filterUnreadCount', { count: unreadCount }) : t('notifications.filterUnread') },
          ].map(f => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[s.filterChip, {
                  borderColor:     active ? theme.accent : theme.border,
                  backgroundColor: active ? theme.accent + '15' : 'transparent',
                }]}
                onPress={() => setFilter(f.key)}
                activeOpacity={0.75}
              >
                <Text style={[s.filterTxt, { color: active ? theme.accent : theme.hint }]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

      </View>{/* end measured top section */}

      {/* ── KEY: bounded scroll container — same pattern as ProfileScreen ── */}
      {loading ? (
        <View style={[s.center, { flex: 1 }]}>
          <ActivityIndicator color={theme.accent} size="large" />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <Animated.View style={{ flex: 1, opacity: fadeA }}>
            <FlatList
              data={notifications}
              keyExtractor={item => item.id}
              style={{ flex: 1 }}
              renderItem={({ item }) => (
                <NotificationCard
                  item={item}
                  onPress={handlePress}
                  onDelete={handleDelete}
                  theme={theme}
                />
              )}
              contentContainerStyle={[s.list, { paddingBottom: tabClear }]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={theme.accent}
                  colors={[theme.accent]}
                />
              }
              onEndReached={() => {
                if (page <= totalPages && !loadingMore) load();
              }}
              onEndReachedThreshold={0.4}
              ListFooterComponent={
                loadingMore
                  ? <ActivityIndicator color={theme.accent} style={{ marginVertical: 16 }} />
                  : null
              }
              ListEmptyComponent={
                <View style={s.empty}>
                  <View style={[s.emptyIcon, { backgroundColor: theme.accent + '12' }]}>
                    <Ionicons name="notifications-off-outline" size={28} color={theme.accent} />
                  </View>
                  <Text style={[s.emptyTitle, { color: theme.foreground }]}>{t('notifications.emptyTitle')}</Text>
                  <Text style={[s.emptySub, { color: theme.hint }]}>
                    {filter === 'unread'
                      ? t('notifications.emptyUnread')
                      : t('notifications.emptyAll')}
                  </Text>
                </View>
              }
            />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root:    { flex: 1 },
  center:  { justifyContent: 'center', alignItems: 'center' },

  // ── Sticky header ──────────────────────────────────────────────────────────
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1,
  },
  backBtn:       { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle:   { fontSize: 17, fontWeight: '900' },
  headerSub:     { fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', gap: 8 },
  actionBtn:     { width: 36, height: 36, borderRadius: 10, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },

  // ── Filter tabs ────────────────────────────────────────────────────────────
  filterRow:  { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 12, gap: 8, borderBottomWidth: 1 },
  filterChip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  filterTxt:  { fontSize: 12, fontWeight: '700' },

  // ── List ──────────────────────────────────────────────────────────────────
  list: { paddingHorizontal: 16, paddingTop: 12 },

  // ── Empty state ───────────────────────────────────────────────────────────
  empty:      { alignItems: 'center', paddingTop: 60 },
  emptyIcon:  { width: 64, height: 64, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  emptySub:   { fontSize: 13, textAlign: 'center', lineHeight: 19, paddingHorizontal: 20 },
});