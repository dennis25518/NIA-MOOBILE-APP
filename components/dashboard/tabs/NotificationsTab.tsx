import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  ScrollView,
  RefreshControl,
  Alert,
  Linking,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { NotificationsSkeleton } from '../../skeletons/NotificationsSkeleton';
import { DefaultUserAvatar } from '../../common/DefaultUserAvatar';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../../lib/core/textNormalize';
import { InAppNotificationRow } from '../../../lib/notifications/pushService';

type NotifFilter = 'all' | 'orders' | 'social' | 'wallet';

interface NotificationsTabProps {
  leads: any[];
  notifications?: InAppNotificationRow[];
  allSellers?: any[];
  listings?: any[];
  followedSellerIds?: string[];
  onToggleFollow?: (sellerId: string, sellerName?: string) => void;
  onPressNotification?: (notif: InAppNotificationRow) => void;
  onMarkAllRead?: () => void;
  loading?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onScroll?: (e: any) => void;
}

type FeedTimelineItem =
  | {
      kind: 'lead';
      id: string;
      createdAtMs: number;
      lead: any;
    }
  | {
      kind: 'notification';
      id: string;
      createdAtMs: number;
      notif: InAppNotificationRow;
    };

const FILTER_LABELS: Record<NotifFilter, string> = {
  all: 'All',
  orders: 'Orders',
  social: 'Social',
  wallet: 'Wallet',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatTzs = (amount: number | string | undefined | null) => {
  if (amount === undefined || amount === null) return '0 TZS';
  const num = typeof amount === 'number' ? amount : parseInt(String(amount).replace(/[^0-9]/g, ''), 10);
  if (isNaN(num)) return '0 TZS';
  return num.toLocaleString() + ' TZS';
};

const formatInstaTime = (iso?: string) => {
  if (!iso) return 'now';
  const date = new Date(iso);
  const diffMin = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d`;
  return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()] || ''}`;
};

const getTimeSection = (createdAtMs: number): 'TODAY' | 'THIS WEEK' | 'EARLIER' => {
  const age = Math.max(0, Date.now() - createdAtMs);
  if (age < DAY_MS) return 'TODAY';
  if (age < 7 * DAY_MS) return 'THIS WEEK';
  return 'EARLIER';
};

const getListingCover = (listing: any): string | null => {
  if (!listing) return null;
  if (listing.thumbnail_url) return listing.thumbnail_url;
  if (Array.isArray(listing.images) && listing.images.length > 0 && listing.images[0]) {
    return listing.images[0];
  }
  return listing.image_url || null;
};

const parseBuyerFromLeadNotes = (notes?: string | null): string | null => {
  if (!notes) return null;
  const match = String(notes).match(/Buyer:\s*([^|]+)/i);
  return match && match[1] ? match[1].trim() : null;
};

const parseFollowerNameFromBody = (body?: string | null): string | null => {
  if (!body) return null;
  const idx = String(body).toLowerCase().indexOf(' started following');
  if (idx > 0) {
    return String(body).slice(0, idx).trim();
  }
  return null;
};

const dialPhone = (phone?: string | null, fallbackName?: string) => {
  const cleaned = String(phone || '').trim();
  if (!cleaned) {
    Alert.alert(
      'Phone Unavailable',
      `${fallbackName || 'This user'} has not added a public phone number yet.`
    );
    return;
  }
  Linking.openURL(`tel:${cleaned}`).catch(() => {
    Alert.alert('Dial Failed', `Could not start phone call to ${cleaned}.`);
  });
};

const getSystemVisual = (
  type: string,
  isDark: boolean,
  defaultIconColor: string
): { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string } => {
  switch (type) {
    case 'wallet':
      return {
        icon: 'wallet',
        color: '#059669',
        bg: isDark ? 'rgba(5, 150, 105, 0.18)' : '#ECFDF5',
      };
    case 'boost':
      return {
        icon: 'flash',
        color: '#E11D48',
        bg: isDark ? 'rgba(225, 29, 72, 0.18)' : '#FFF1F2',
      };
    case 'verification':
      return {
        icon: 'checkmark-circle',
        color: '#0EA5E9',
        bg: isDark ? 'rgba(14, 165, 233, 0.18)' : '#F0F9FF',
      };
    case 'order':
      return {
        icon: 'bag-handle',
        color: '#2563EB',
        bg: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF',
      };
    default:
      return {
        icon: 'notifications',
        color: defaultIconColor,
        bg: isDark ? 'rgba(148, 163, 184, 0.16)' : '#F1F5F9',
      };
  }
};

export const NotificationsTab: React.FC<NotificationsTabProps> = ({
  leads,
  notifications = [],
  allSellers = [],
  listings = [],
  followedSellerIds = [],
  onToggleFollow,
  onPressNotification,
  onMarkAllRead,
  loading = false,
  refreshing,
  onRefresh,
  onScroll,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [notifFilter, setNotifFilter] = useState<NotifFilter>('all');
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<{
    isDirectOrder: boolean;
    itemTitle: string;
    priceLabel: string;
    productImage: string | null;
    buyerName: string;
    buyerPhone: string | null;
    location: string | null;
    notes: string | null;
    timeLabel: string;
    notifForFallback?: InAppNotificationRow;
  } | null>(null);

  const triggerHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const sellerById = useMemo(() => {
    const map = new Map<string, any>();
    allSellers.forEach((s) => {
      if (s?.id) map.set(String(s.id), s);
    });
    listings.forEach((l) => {
      const s = l?.sellers;
      if (s?.id && !map.has(String(s.id))) {
        map.set(String(s.id), s);
      }
    });
    return map;
  }, [allSellers, listings]);

  const listingById = useMemo(() => {
    const map = new Map<string, any>();
    listings.forEach((l) => {
      if (l?.id) map.set(String(l.id), l);
    });
    return map;
  }, [listings]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  // Build unified, deduplicated, chronologically sorted timeline
  const timelineSections = useMemo(() => {
    const items: FeedTimelineItem[] = [];

    const includeLead = notifFilter === 'all' || notifFilter === 'orders';
    if (includeLead) {
      leads.forEach((lead) => {
        const ts = lead?.created_at ? new Date(lead.created_at).getTime() : Date.now();
        items.push({
          kind: 'lead',
          id: `lead_${lead.id}`,
          createdAtMs: Number.isFinite(ts) ? ts : 0,
          lead,
        });
      });
    }

    notifications.forEach((notif) => {
      const t = String(notif.type || 'system');
      const matchesFilter =
        notifFilter === 'all' ||
        (notifFilter === 'orders' && t === 'order') ||
        (notifFilter === 'social' && (t === 'follower' || t === 'review')) ||
        (notifFilter === 'wallet' &&
          (t === 'wallet' || t === 'boost' || t === 'verification' || t === 'system'));
      if (!matchesFilter) return;

      // Avoid duplicate order rows when direct lead already exists with full Call Buyer details
      const notifTs = notif.created_at ? new Date(notif.created_at).getTime() : Date.now();
      const notifListingId = notif.data?.listingId ? String(notif.data.listingId) : '';
      if (t === 'order' && notifListingId && includeLead) {
        const hasMatchingLead = leads.some((lead) => {
          const leadListingId = lead?.matched_listing_id ? String(lead.matched_listing_id) : '';
          if (!leadListingId || leadListingId !== notifListingId) return false;
          const leadTs = lead?.created_at ? new Date(lead.created_at).getTime() : 0;
          return Math.abs(leadTs - notifTs) <= 90 * 1000;
        });
        if (hasMatchingLead) return;
      }

      items.push({
        kind: 'notification',
        id: `notif_${notif.id}`,
        createdAtMs: Number.isFinite(notifTs) ? notifTs : 0,
        notif,
      });
    });

    items.sort((a, b) => b.createdAtMs - a.createdAtMs);

    const groups: Record<'TODAY' | 'THIS WEEK' | 'EARLIER', FeedTimelineItem[]> = {
      TODAY: [],
      'THIS WEEK': [],
      EARLIER: [],
    };
    items.forEach((item) => {
      groups[getTimeSection(item.createdAtMs)].push(item);
    });

    return (['TODAY', 'THIS WEEK', 'EARLIER'] as const)
      .filter((label) => groups[label].length > 0)
      .map((label) => ({ label, data: groups[label] }));
  }, [leads, notifications, notifFilter]);

  if (loading && leads.length === 0 && notifications.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <NotificationsSkeleton />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textPrimary} />
      }
      showsVerticalScrollIndicator={false}
      onScroll={onScroll}
      scrollEventThrottle={16}
    >
      <View style={styles.notificationsHeaderCard}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.notificationsTitle}>Notifications</Text>
          {unreadCount > 0 && onMarkAllRead && (
            <TouchableOpacity
              style={styles.markReadBtn}
              onPress={() => {
                triggerHaptic();
                onMarkAllRead();
              }}
              activeOpacity={0.75}
            >
              <Text style={styles.markReadBtnText}>Mark all read</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.notifFilterRow}>
          {(['all', 'orders', 'social', 'wallet'] as const).map((filter) => {
            const isActive = notifFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[styles.notifFilterPill, isActive && styles.notifFilterPillActive]}
                onPress={() => {
                  triggerHaptic();
                  setNotifFilter(filter);
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.notifFilterPillText, isActive && styles.notifFilterPillTextActive]}>
                  {FILTER_LABELS[filter]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {timelineSections.map((section) => (
        <View key={section.label} style={styles.sectionBlock}>
          <Text style={styles.notifSectionLabel}>{section.label}</Text>

          {section.data.map((entry) => {
            if (entry.kind === 'lead') {
              const lead = entry.lead;
              const isDirectOrder = lead.source === 'app-order' || lead.status === 'direct_order';
              const listingId = lead.matched_listing_id ? String(lead.matched_listing_id) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = getListingCover(matchedListing);
              const buyerName = sanitizeDisplayName(
                parseBuyerFromLeadNotes(lead.notes) || lead.buyer_phone || 'A buyer',
                'A buyer'
              );
              const itemTitle = lead.item_requested || matchedListing?.title || lead.query_text || 'your product';
              const priceLabel = lead.budget_tzs ? formatTzs(lead.budget_tzs) : '';
              const timeStr = formatInstaTime(lead.created_at);

              const handleOpenLeadModal = () => {
                triggerHaptic();
                setSelectedOrderDetail({
                  isDirectOrder,
                  itemTitle,
                  priceLabel,
                  productImage,
                  buyerName,
                  buyerPhone: lead.buyer_phone || null,
                  location: lead.location || null,
                  notes: lead.notes || (lead.query_text && lead.query_text !== itemTitle ? lead.query_text : null),
                  timeLabel: timeStr,
                });
              };

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.instaRow}
                  activeOpacity={0.78}
                  onPress={handleOpenLeadModal}
                >
                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View
                      style={[
                        styles.iconCircleLeft,
                        { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF' },
                      ]}
                    >
                      <Ionicons
                        name={isDirectOrder ? 'bag-handle' : 'sparkles'}
                        size={20}
                        color={isDirectOrder ? '#2563EB' : '#059669'}
                      />
                    </View>
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    <Text style={styles.rowBoldText}>{buyerName}</Text>
                    {isDirectOrder ? ' ordered ' : ' requested '}
                    <Text style={styles.rowBoldText}>{itemTitle}</Text>
                    {priceLabel ? ` (${priceLabel})` : ''}.{' '}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>

                  <TouchableOpacity
                    style={styles.orderCallBtn}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      if (lead.buyer_phone) {
                        dialPhone(lead.buyer_phone, buyerName);
                      } else {
                        handleOpenLeadModal();
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.orderCallBtnText}>
                      {lead.buyer_phone ? 'Call' : 'View'}
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }

            const { notif } = entry;
            const type = String(notif.type || 'system');
            const payload = notif.data || {};
            const timeStr = formatInstaTime(notif.created_at);
            const unreadBg = !notif.is_read
              ? { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.08)' : 'rgba(37, 99, 235, 0.04)' }
              : null;

            // 1. FOLLOWER NOTIFICATION (Instagram exact layout: real avatar | "<Name> started following you. 14 Nov" | Follow Back / Call)
            if (type === 'follower') {
              const actorId = payload.sellerId
                ? String(payload.sellerId)
                : notif.actor_id
                ? String(notif.actor_id)
                : '';
              const sellerObj = actorId ? sellerById.get(actorId) : null;
              const actorAvatar = payload.actorAvatar || sellerObj?.avatar_url || null;
              const actorName = sanitizeDisplayName(
                payload.actorName ||
                  sellerObj?.full_name ||
                  parseFollowerNameFromBody(notif.body) ||
                  'Nia User',
                'Nia User'
              );
              const actorPhone =
                payload.actorPhone || sellerObj?.phone || sellerObj?.whatsapp_phone || null;
              const isFollowingActor = Boolean(actorId && followedSellerIds.includes(actorId));

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    onPressNotification?.(notif);
                  }}
                >
                  {actorAvatar ? (
                    <Image
                      source={{ uri: actorAvatar }}
                      style={styles.avatarLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <DefaultUserAvatar size={44} />
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    <Text style={styles.rowBoldText}>{actorName}</Text>
                    {' started following you. '}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>

                  {actorId && !isFollowingActor && (
                    <TouchableOpacity
                      style={styles.primaryActionBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        triggerHaptic();
                        onToggleFollow?.(actorId, actorName);
                      }}
                      activeOpacity={0.82}
                    >
                      <Text style={styles.primaryActionText}>Follow Back</Text>
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              );
            }

            // 2. ORDER NOTIFICATION (real product image on left | straight inline copy | Call / View)
            if (type === 'order') {
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);
              const buyerName = sanitizeDisplayName(payload.buyerName || 'A buyer', 'A buyer');
              const listingTitle = payload.listingTitle || matchedListing?.title || 'your product';
              const priceLabel = payload.priceTzs ? formatTzs(payload.priceTzs) : '';
              const buyerPhone = payload.buyerPhone || null;

              const openOrderDetailCard = () => {
                triggerHaptic();
                setSelectedOrderDetail({
                  isDirectOrder: true,
                  itemTitle: listingTitle,
                  priceLabel,
                  productImage,
                  buyerName,
                  buyerPhone,
                  location: matchedListing?.location || null,
                  notes: notif.body || null,
                  timeLabel: timeStr,
                  notifForFallback: notif,
                });
              };

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={openOrderDetailCard}
                >
                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View
                      style={[
                        styles.iconCircleLeft,
                        { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF' },
                      ]}
                    >
                      <Ionicons name="bag-handle" size={20} color="#2563EB" />
                    </View>
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    {payload.listingTitle ? (
                      <>
                        <Text style={styles.rowBoldText}>{buyerName}</Text>
                        {' ordered '}
                        <Text style={styles.rowBoldText}>{listingTitle}</Text>
                        {priceLabel ? ` (${priceLabel})` : ''}.{' '}
                      </>
                    ) : (
                      `${notif.body} `
                    )}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>

                  <TouchableOpacity
                    style={styles.orderCallBtn}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      if (buyerPhone) {
                        dialPhone(buyerPhone, buyerName);
                      } else {
                        openOrderDetailCard();
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.orderCallBtnText}>{buyerPhone ? 'Call' : 'View'}</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }

            // 3. REVIEW NOTIFICATION (reviewer avatar left | inline text | product thumbnail right)
            if (type === 'review') {
              const actorId = notif.actor_id ? String(notif.actor_id) : '';
              const sellerObj = actorId ? sellerById.get(actorId) : null;
              const actorAvatar = payload.actorAvatar || sellerObj?.avatar_url || null;
              const reviewerName = sanitizeDisplayName(
                payload.actorName || sellerObj?.full_name || 'A buyer',
                'A buyer'
              );
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    onPressNotification?.(notif);
                  }}
                >
                  {actorAvatar ? (
                    <Image
                      source={{ uri: actorAvatar }}
                      style={styles.avatarLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <DefaultUserAvatar size={44} />
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    {payload.rating ? (
                      <>
                        <Text style={styles.rowBoldText}>{reviewerName}</Text>
                        {` left a ${payload.rating}★ review. `}
                      </>
                    ) : (
                      `${notif.body} `
                    )}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>

                  {productImage && (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbRight}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  )}
                </TouchableOpacity>
              );
            }

            // 4. BOOST NOTIFICATION (real product image on left | straight inline copy)
            if (type === 'boost') {
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);
              const listingTitle = payload.listingTitle || matchedListing?.title || 'Your listing';

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    onPressNotification?.(notif);
                  }}
                >
                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View
                      style={[
                        styles.iconCircleLeft,
                        { backgroundColor: isDark ? 'rgba(225, 29, 72, 0.18)' : '#FFF1F2' },
                      ]}
                    >
                      <Ionicons name="flash" size={20} color="#E11D48" />
                    </View>
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    <Text style={styles.rowBoldText}>{listingTitle}</Text>
                    {' boost is now live. '}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>
                </TouchableOpacity>
              );
            }

            // 5. WALLET / VERIFICATION / SYSTEM (clean inline row)
            const visual = getSystemVisual(type, isDark, colors.textPrimary);
            return (
              <TouchableOpacity
                key={entry.id}
                style={[styles.instaRow, unreadBg]}
                activeOpacity={0.78}
                onPress={() => {
                  triggerHaptic();
                  onPressNotification?.(notif);
                }}
              >
                <View style={[styles.iconCircleLeft, { backgroundColor: visual.bg }]}>
                  <Ionicons name={visual.icon} size={20} color={visual.color} />
                </View>

                <Text style={styles.rowInlineText} numberOfLines={3}>
                  {notif.body || notif.title}{' '}
                  <Text style={styles.rowTimeText}>{timeStr}</Text>
                </Text>

                {!notif.is_read && <View style={styles.unreadDot} />}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}

      {timelineSections.length === 0 && (
        <View style={styles.emptyFeedBox}>
          <Ionicons name="notifications-outline" size={42} color="#94A3B8" />
          <Text style={styles.emptyFeedTitle}>
            {notifFilter === 'all'
              ? 'No notifications yet'
              : `No ${FILTER_LABELS[notifFilter].toLowerCase()} yet`}
          </Text>
          <Text style={styles.emptyFeedSub}>
            New orders, followers, reviews, and wallet updates will appear here in real time.
          </Text>
        </View>
      )}

      {/* PROPER ORDER DETAILS MODAL CARD */}
      <Modal
        visible={Boolean(selectedOrderDetail)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSelectedOrderDetail(null)}
      >
        <TouchableWithoutFeedback onPress={() => setSelectedOrderDetail(null)}>
          <View style={styles.orderModalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.orderModalCard}>
                {/* Header */}
                <View style={styles.orderModalHeader}>
                  <View style={styles.orderModalBadge}>
                    <Ionicons
                      name={selectedOrderDetail?.isDirectOrder ? 'bag-handle' : 'sparkles'}
                      size={16}
                      color={colors.textPrimary}
                    />
                    <Text style={styles.orderModalHeaderTitle}>
                      {selectedOrderDetail?.isDirectOrder ? 'Order Details' : 'Buyer Inquiry'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.orderModalCloseIconBtn}
                    onPress={() => setSelectedOrderDetail(null)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons name="close" size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                {/* Product Summary Strip */}
                <View style={styles.orderProductStrip}>
                  {selectedOrderDetail?.productImage ? (
                    <Image
                      source={{ uri: selectedOrderDetail.productImage }}
                      style={styles.orderModalProductImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View
                      style={[
                        styles.orderModalProductImg,
                        { alignItems: 'center', justifyContent: 'center' },
                      ]}
                    >
                      <Ionicons name="cube-outline" size={24} color={colors.textMuted} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderModalItemTitle} numberOfLines={2}>
                      {selectedOrderDetail?.itemTitle || 'Product Item'}
                    </Text>
                    {Boolean(selectedOrderDetail?.priceLabel) && (
                      <Text style={styles.orderModalPrice}>{selectedOrderDetail?.priceLabel}</Text>
                    )}
                  </View>
                </View>

                {/* Structured Info Rows */}
                <View style={styles.orderInfoList}>
                  <View style={styles.orderInfoRow}>
                    <Ionicons name="person-outline" size={16} color={colors.textMuted} />
                    <Text style={styles.orderInfoLabel}>Buyer</Text>
                    <Text style={styles.orderInfoValue} numberOfLines={1}>
                      {selectedOrderDetail?.buyerName || 'Customer'}
                    </Text>
                  </View>

                  <View style={styles.orderInfoRow}>
                    <Ionicons name="call-outline" size={16} color={colors.textMuted} />
                    <Text style={styles.orderInfoLabel}>Phone</Text>
                    <Text style={styles.orderInfoValue}>
                      {selectedOrderDetail?.buyerPhone || 'Not provided'}
                    </Text>
                  </View>

                  {Boolean(selectedOrderDetail?.location) && (
                    <View style={styles.orderInfoRow}>
                      <Ionicons name="location-outline" size={16} color={colors.textMuted} />
                      <Text style={styles.orderInfoLabel}>Location</Text>
                      <Text style={styles.orderInfoValue} numberOfLines={2}>
                        {selectedOrderDetail?.location}
                      </Text>
                    </View>
                  )}

                  {Boolean(selectedOrderDetail?.notes) && (
                    <View style={styles.orderInfoRow}>
                      <Ionicons name="document-text-outline" size={16} color={colors.textMuted} />
                      <Text style={styles.orderInfoLabel}>Details</Text>
                      <Text style={styles.orderInfoValue} numberOfLines={3}>
                        {selectedOrderDetail?.notes}
                      </Text>
                    </View>
                  )}

                  <View style={styles.orderInfoRow}>
                    <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                    <Text style={styles.orderInfoLabel}>Received</Text>
                    <Text style={styles.orderInfoValue}>{selectedOrderDetail?.timeLabel}</Text>
                  </View>
                </View>

                {/* Actions */}
                <View style={styles.orderModalActions}>
                  <TouchableOpacity
                    style={styles.orderModalSecondaryBtn}
                    onPress={() => {
                      const fallbackNotif = selectedOrderDetail?.notifForFallback;
                      setSelectedOrderDetail(null);
                      if (fallbackNotif) {
                        onPressNotification?.(fallbackNotif);
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.orderModalSecondaryText}>
                      {selectedOrderDetail?.notifForFallback ? 'View Post' : 'Close'}
                    </Text>
                  </TouchableOpacity>

                  {Boolean(selectedOrderDetail?.buyerPhone) && (
                    <TouchableOpacity
                      style={styles.orderModalPrimaryBtn}
                      onPress={() => {
                        const phone = selectedOrderDetail?.buyerPhone;
                        const name = selectedOrderDetail?.buyerName;
                        setSelectedOrderDetail(null);
                        dialPhone(phone, name);
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="call" size={16} color={colors.primaryText} />
                      <Text style={styles.orderModalPrimaryText}>Call Buyer</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    scrollContent: {
      paddingTop: 8,
    },
    notificationsHeaderCard: {
      paddingHorizontal: 16,
      paddingVertical: 14,
      backgroundColor: colors.bg,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSubtle,
      marginBottom: 8,
    },
    headerTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    notificationsTitle: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    markReadBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    markReadBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    notifFilterRow: {
      flexDirection: 'row',
      gap: 8,
    },
    notifFilterPill: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    notifFilterPillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    notifFilterPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    notifFilterPillTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    sectionBlock: {
      marginTop: 8,
    },
    notifSectionLabel: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.6,
      paddingHorizontal: 16,
      marginTop: 8,
      marginBottom: 6,
    },
    instaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 11,
      gap: 12,
    },
    avatarLeft: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surface,
    },
    productThumbLeft: {
      width: 46,
      height: 46,
      borderRadius: 10,
      backgroundColor: colors.surface,
    },
    productThumbRight: {
      width: 44,
      height: 44,
      borderRadius: 8,
      backgroundColor: colors.surface,
    },
    iconCircleLeft: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowInlineText: {
      flex: 1,
      fontSize: 13.5,
      lineHeight: 18.5,
      color: colors.textPrimary,
    },
    rowBoldText: {
      fontWeight: '700',
      color: colors.textPrimary,
    },
    rowTimeText: {
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textMuted,
    },
    primaryActionBtn: {
      backgroundColor: colors.primaryBg,
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 96,
    },
    primaryActionText: {
      color: colors.primaryText,
      fontSize: 12.5,
      fontWeight: '700',
    },
    orderCallBtn: {
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.45)' : '#0F172A',
      paddingHorizontal: 16,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 74,
    },
    orderCallBtnText: {
      color: colors.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
    },
    orderModalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.56)',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    orderModalCard: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: colors.cardBg,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 18,
    },
    orderModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    orderModalBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    orderModalHeaderTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    orderModalCloseIconBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orderProductStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 10,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      marginBottom: 14,
    },
    orderModalProductImg: {
      width: 54,
      height: 54,
      borderRadius: 10,
      backgroundColor: colors.bg,
    },
    orderModalItemTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 3,
    },
    orderModalPrice: {
      fontSize: 13.5,
      fontWeight: '800',
      color: '#059669',
    },
    orderInfoList: {
      gap: 10,
      marginBottom: 18,
    },
    orderInfoRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    orderInfoLabel: {
      width: 66,
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    orderInfoValue: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
      lineHeight: 18,
    },
    orderModalActions: {
      flexDirection: 'row',
      gap: 10,
    },
    orderModalSecondaryBtn: {
      flex: 1,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orderModalSecondaryText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    orderModalPrimaryBtn: {
      flex: 1.4,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    orderModalPrimaryText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#2563EB',
    },
    emptyFeedBox: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 64,
      paddingHorizontal: 28,
    },
    emptyFeedTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 12,
      marginBottom: 4,
      textAlign: 'center',
    },
    emptyFeedSub: {
      fontSize: 13,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
    },
  });
