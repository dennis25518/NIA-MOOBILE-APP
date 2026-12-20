import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { NotificationsSkeleton } from '../../skeletons/NotificationsSkeleton';
import { DefaultUserAvatar } from '../../common/DefaultUserAvatar';
import { OrderDetailData } from '../../orders/OrderDetailScreen';
import { ReviewDetailData } from '../../orders/ReviewDetailScreen';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../../lib/core/textNormalize';
import {
  normalizeOrderStatus,
  OrderStatus,
} from '../../../lib/commerce/orderStatusStore';
import { InAppNotificationRow } from '../../../lib/notifications/pushService';

const NIA_COIN_SVG = require('../../../assets/coin.svg');

type NotifFilter = 'all' | 'orders' | 'social';

interface NotificationsTabProps {
  leads: any[];
  notifications?: InAppNotificationRow[];
  allSellers?: any[];
  listings?: any[];
  followedSellerIds?: string[];
  currentSellerId?: string | null;
  onToggleFollow?: (sellerId: string, sellerName?: string) => void;
  onPressNotification?: (notif: InAppNotificationRow) => void;
  onOpenOrderDetail?: (order: OrderDetailData) => void;
  onOpenReviewDetail?: (review: ReviewDetailData) => void;
  onCallBackOrder?: (order: OrderDetailData) => void;
  onMarkAllRead?: () => void;
  loading?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  isPagerDragging?: boolean;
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

const normalizePhoneMatchKey = (raw?: string | null): string => {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length < 7) return '';
  return digits.slice(-9);
};

interface ParsedOrderNotes {
  quantity: number;
  fulfillment: 'Pickup' | 'Delivery' | null;
  buyerName: string | null;
  quickTags: string[];
  customNote: string | null;
}

const parseOrderNotes = (rawNotes?: string | null): ParsedOrderNotes => {
  let quantity = 1;
  let fulfillment: 'Pickup' | 'Delivery' | null = null;
  let buyerName: string | null = null;
  let quickTags: string[] = [];
  const noteParts: string[] = [];

  if (!rawNotes) {
    return { quantity, fulfillment, buyerName, quickTags, customNote: null };
  }

  const segments = String(rawNotes)
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    const qtyMatch = seg.match(/^Qty:\s*(\d+)$/i);
    if (qtyMatch) {
      const parsed = parseInt(qtyMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) quantity = parsed;
      continue;
    }

    const fulMatch = seg.match(/^Fulfillment:\s*(.+)$/i);
    if (fulMatch) {
      const val = fulMatch[1].toLowerCase();
      if (val.includes('pickup')) fulfillment = 'Pickup';
      else if (val.includes('delivery')) fulfillment = 'Delivery';
      continue;
    }

    const buyerMatch = seg.match(/^Buyer:\s*(.+)$/i);
    if (buyerMatch) {
      buyerName = buyerMatch[1].trim() || null;
      continue;
    }

    const tagsMatch = seg.match(/^Tags:\s*(.+)$/i);
    if (tagsMatch) {
      quickTags = tagsMatch[1]
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      continue;
    }

    const notesMatch = seg.match(/^Notes:\s*(.+)$/i);
    if (notesMatch) {
      const n = notesMatch[1].trim();
      if (n) noteParts.push(n);
      continue;
    }

    noteParts.push(seg);
  }

  return {
    quantity,
    fulfillment,
    buyerName,
    quickTags,
    customNote: noteParts.length > 0 ? noteParts.join(' · ') : null,
  };
};

const parseFollowerNameFromBody = (body?: string | null): string | null => {
  if (!body) return null;
  const idx = String(body).toLowerCase().indexOf(' started following');
  if (idx > 0) {
    return String(body).slice(0, idx).trim();
  }
  return null;
};

const parseRatingFromText = (
  title?: string | null,
  body?: string | null
): number | null => {
  const combined = `${title || ''} ${body || ''}`;
  const match =
    combined.match(/([1-5])\s*★/) ||
    combined.match(/\b([1-5])\s*(?:stars?|\/\s*5)\b/i);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return num >= 1 && num <= 5 ? num : null;
};

const parseReviewerNameFromBody = (body?: string | null): string | null => {
  const raw = String(body || '').trim();
  if (!raw) return null;
  const ratedIdx = raw.toLowerCase().indexOf(' rated your store');
  if (ratedIdx > 0) {
    return raw.slice(0, ratedIdx).trim();
  }
  const colonIdx = raw.indexOf(':');
  if (colonIdx > 1 && colonIdx < 50) {
    return raw.slice(0, colonIdx).trim();
  }
  return null;
};

const extractReviewPreview = (
  body?: string | null,
  reviewerName?: string | null
): string | null => {
  const raw = String(body || '').trim();
  if (!raw) return null;
  if (/rated your store\s+[1-5]\s+stars?\.?$/i.test(raw)) {
    return null;
  }
  const colonIdx = raw.indexOf(':');
  let cleaned = raw;
  if (colonIdx > 0 && colonIdx < 60) {
    const prefix = raw.slice(0, colonIdx).trim().toLowerCase();
    const target = String(reviewerName || '').trim().toLowerCase();
    if (
      !target ||
      prefix === target ||
      target.includes(prefix) ||
      prefix.includes(target)
    ) {
      cleaned = raw.slice(colonIdx + 1).trim();
    }
  }
  cleaned = cleaned.replace(/^"+|"+$/g, '').trim();
  return cleaned || null;
};

const parseCoinsAmountFromBody = (body?: string | null): number | null => {
  const match = String(body || '').match(/([0-9,]+)\s+nia\s+coins?/i);
  if (!match) return null;
  const parsed = parseInt(match[1].replace(/,/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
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
    case 'call':
      return {
        icon: 'call-outline',
        color: defaultIconColor,
        bg: isDark ? 'rgba(148, 163, 184, 0.16)' : '#F1F5F9',
      };
    case 'order':
      return {
        icon: 'bag-handle-outline',
        color: defaultIconColor,
        bg: isDark ? 'rgba(148, 163, 184, 0.16)' : '#F1F5F9',
      };
    default:
      return {
        icon: 'notifications',
        color: defaultIconColor,
        bg: isDark ? 'rgba(148, 163, 184, 0.16)' : '#F1F5F9',
      };
  }
};

const getOrderStatusPillStyle = (
  status: OrderStatus,
  isDark: boolean
): { label: string; bg: string; color: string } | null => {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        bg: isDark ? 'rgba(59, 130, 246, 0.22)' : 'rgba(37, 99, 235, 0.12)',
        color: isDark ? '#60A5FA' : '#2563EB',
      };
    case 'completed':
      return {
        label: 'Completed',
        bg: isDark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(5, 150, 105, 0.12)',
        color: isDark ? '#34D399' : '#059669',
      };
    case 'declined':
      return {
        label: 'Declined',
        bg: isDark ? 'rgba(239, 68, 68, 0.2)' : 'rgba(220, 38, 38, 0.1)',
        color: isDark ? '#F87171' : '#DC2626',
      };
    default:
      return null;
  }
};

export const NotificationsTab: React.FC<NotificationsTabProps> = ({
  leads,
  notifications = [],
  allSellers = [],
  listings = [],
  followedSellerIds = [],
  currentSellerId = null,
  onToggleFollow,
  onPressNotification,
  onOpenOrderDetail,
  onOpenReviewDetail,
  onCallBackOrder,
  onMarkAllRead,
  loading = false,
  refreshing,
  onRefresh,
  isPagerDragging = false,
  onScroll,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [notifFilter, setNotifFilter] = useState<NotifFilter>('all');

  const triggerHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const { sellerById, sellerByPhone } = useMemo(() => {
    const idMap = new Map<string, any>();
    const phoneMap = new Map<string, any>();
    const addSeller = (s: any) => {
      if (!s) return;
      if (s.id && !idMap.has(String(s.id))) {
        idMap.set(String(s.id), s);
      }
      const pk1 = normalizePhoneMatchKey(s.phone);
      if (pk1 && !phoneMap.has(pk1)) phoneMap.set(pk1, s);
      const pk2 = normalizePhoneMatchKey(s.whatsapp_phone);
      if (pk2 && !phoneMap.has(pk2)) phoneMap.set(pk2, s);
    };
    allSellers.forEach(addSeller);
    listings.forEach((l) => addSeller(l?.sellers));
    return { sellerById: idMap, sellerByPhone: phoneMap };
  }, [allSellers, listings]);

  const listingById = useMemo(() => {
    const map = new Map<string, any>();
    listings.forEach((l) => {
      if (l?.id) map.set(String(l.id), l);
    });
    return map;
  }, [listings]);

  const { orderImageByListingId, orderImageByTitle } = useMemo(() => {
    const idMap = new Map<string, string>();
    const titleMap = new Map<string, string>();
    notifications.forEach((n) => {
      if (String(n.type || '') !== 'order') return;
      const p = n.data || {};
      const img = p.listingImage ? String(p.listingImage) : '';
      if (!img) return;
      if (p.listingId && !idMap.has(String(p.listingId))) {
        idMap.set(String(p.listingId), img);
      }
      if (p.listingTitle) {
        const key = String(p.listingTitle).toLowerCase().trim();
        if (key && !titleMap.has(key)) {
          titleMap.set(key, img);
        }
      }
    });
    return { orderImageByListingId: idMap, orderImageByTitle: titleMap };
  }, [notifications]);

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
      if (t === 'wallet' || t === 'boost') return;
      const matchesFilter =
        notifFilter === 'all' ||
        (notifFilter === 'orders' && t === 'order') ||
        (notifFilter === 'social' && (t === 'follower' || t === 'review'));
      if (!matchesFilter) return;

      // Avoid duplicate order rows when direct lead already exists with full details
      const notifTs = notif.created_at ? new Date(notif.created_at).getTime() : Date.now();
      const notifOrderId = notif.data?.orderId ? String(notif.data.orderId) : '';
      const notifListingId = notif.data?.listingId ? String(notif.data.listingId) : '';
      const bodyStr = String(notif.body || '');
      const bodyLower = bodyStr.toLowerCase();
      const bodyQuotedTitle = bodyStr.match(/"([^"]+)"/)?.[1] || '';
      const notifTitleKey = String(notif.data?.listingTitle || bodyQuotedTitle)
        .toLowerCase()
        .trim();
      const isBuyerOrderStatusUpdate = Boolean(notif.data?.orderStatus);
      if (t === 'order' && includeLead && !isBuyerOrderStatusUpdate) {
        const hasMatchingLead = leads.some((lead) => {
          if (notifOrderId && String(lead.id) === notifOrderId) {
            return true;
          }
          const leadTs = lead?.created_at ? new Date(lead.created_at).getTime() : 0;
          if (Math.abs(leadTs - notifTs) > 5 * 60 * 1000) return false;
          const leadListingId = lead?.matched_listing_id ? String(lead.matched_listing_id) : '';
          if (notifListingId && leadListingId && leadListingId === notifListingId) {
            return true;
          }
          const leadTitleKey = String(lead?.item_requested || '').toLowerCase().trim();
          if (notifTitleKey && leadTitleKey && leadTitleKey === notifTitleKey) {
            return true;
          }
          return Boolean(leadTitleKey.length >= 2 && bodyLower.includes(leadTitleKey));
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
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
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
          {(['all', 'orders', 'social'] as const).map((filter) => {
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

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textPrimary}
            colors={[colors.textPrimary]}
            progressBackgroundColor={colors.surfaceElevated}
          />
        }
        scrollEnabled={!isPagerDragging}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >

      {timelineSections.map((section) => (
        <View key={section.label} style={styles.sectionBlock}>
          <Text style={styles.notifSectionLabel}>{section.label}</Text>

          {section.data.map((entry) => {
            if (entry.kind === 'lead') {
              const lead = entry.lead;
              const isDirectOrder = lead.source === 'app-order' || lead.status === 'direct_order';
              const orderStatus = normalizeOrderStatus(lead.order_status);
              const statusPill = isDirectOrder
                ? getOrderStatusPillStyle(orderStatus, isDark)
                : null;
              const listingId = lead.matched_listing_id ? String(lead.matched_listing_id) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const itemTitle = sanitizeListingTitle(
                lead.item_requested || matchedListing?.title || lead.query_text,
                'your product'
              );
              const parsed = parseOrderNotes(lead.notes);
              const buyerIdFromLead = lead.buyer_id ? String(lead.buyer_id) : null;
              const buyerPhone = lead.buyer_phone ? String(lead.buyer_phone).trim() : null;
              const matchedBuyer =
                (buyerIdFromLead ? sellerById.get(buyerIdFromLead) : null) ||
                (buyerPhone ? sellerByPhone.get(normalizePhoneMatchKey(buyerPhone)) : null) ||
                null;
              const buyerName = sanitizeDisplayName(
                parsed.buyerName || matchedBuyer?.full_name || buyerPhone || 'A buyer',
                'A buyer'
              );
              const productImage =
                getListingCover(matchedListing) ||
                (listingId ? orderImageByListingId.get(listingId) : null) ||
                orderImageByTitle.get(String(itemTitle).toLowerCase().trim()) ||
                null;
              const totalPriceNum =
                typeof lead.budget_tzs === 'number' && lead.budget_tzs > 0
                  ? lead.budget_tzs
                  : null;
              const unitRaw = matchedListing?.price_tzs ?? matchedListing?.price ?? null;
              const unitPriceNum =
                typeof unitRaw === 'number' && unitRaw > 0
                  ? unitRaw
                  : parseInt(String(unitRaw ?? '').replace(/[^0-9]/g, ''), 10) ||
                    (totalPriceNum && parsed.quantity > 0
                      ? Math.round(totalPriceNum / parsed.quantity)
                      : null);
              const priceLabel = totalPriceNum ? formatTzs(totalPriceNum) : '';
              const timeStr = formatInstaTime(lead.created_at);
              const cleanedLocation = lead.location
                ? String(lead.location).replace(/^(Meet & )?Pickup\s*\((.+)\)$/i, '$2').trim()
                : null;

              const customNote =
                parsed.customNote ||
                (!isDirectOrder && lead.query_text && lead.query_text !== itemTitle
                  ? lead.query_text
                  : null);

              const orderDetail: OrderDetailData = {
                id: String(lead.id),
                leadId: String(lead.id),
                orderStatus,
                isDirectOrder,
                itemTitle,
                priceLabel,
                unitPriceNum,
                totalPriceNum,
                quantity: parsed.quantity,
                fulfillment:
                  parsed.fulfillment ||
                  (String(lead.location || '').toLowerCase().includes('pickup')
                    ? 'Pickup'
                    : null),
                productImage,
                listingId: listingId || null,
                matchedListing: matchedListing || null,
                buyerId: buyerIdFromLead || (matchedBuyer?.id ? String(matchedBuyer.id) : null),
                buyerName,
                buyerAvatar: matchedBuyer?.avatar_url || null,
                buyerPhone: buyerPhone || matchedBuyer?.phone || matchedBuyer?.whatsapp_phone || null,
                buyerVerified: Boolean(matchedBuyer?.is_verified),
                buyerLocation: matchedBuyer?.location || null,
                buyerObj: matchedBuyer || null,
                location:
                  cleanedLocation && cleanedLocation.toLowerCase() !== 'pickup'
                    ? cleanedLocation
                    : null,
                quickTags: parsed.quickTags,
                buyerNote: customNote,
                timeLabel: timeStr,
              };

              const canCallBack = Boolean(orderDetail.buyerPhone || orderDetail.buyerId);

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.instaRow}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    onOpenOrderDetail?.(orderDetail);
                  }}
                >
                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : orderDetail.buyerAvatar ? (
                    <Image
                      source={{ uri: orderDetail.buyerAvatar }}
                      style={styles.avatarLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={styles.neutralIconCircleLeft}>
                      <Ionicons
                        name={isDirectOrder ? 'bag-handle-outline' : 'sparkles-outline'}
                        size={20}
                        color={colors.textPrimary}
                      />
                    </View>
                  )}

                  <View style={styles.rowTextColumn}>
                    <Text style={styles.rowInlineTextNested} numberOfLines={3}>
                      <Text style={styles.rowBoldText}>{buyerName}</Text>
                      {isDirectOrder ? ' ordered ' : ' requested '}
                      {parsed.quantity > 1 ? `${parsed.quantity}× ` : ''}
                      <Text style={styles.rowBoldText}>{itemTitle}</Text>
                      {priceLabel ? ` (${priceLabel})` : ''}.{' '}
                      <Text style={styles.rowTimeText}>{timeStr}</Text>
                    </Text>
                    {statusPill && (
                      <View
                        style={[
                          styles.inlineStatusPill,
                          { backgroundColor: statusPill.bg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.inlineStatusPillText,
                            { color: statusPill.color },
                          ]}
                        >
                          {statusPill.label}
                        </Text>
                      </View>
                    )}
                  </View>

                  {isDirectOrder ? (
                    orderStatus === 'pending' ? (
                      <TouchableOpacity
                        style={styles.orderReviewBtn}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          triggerHaptic();
                          onOpenOrderDetail?.(orderDetail);
                        }}
                        activeOpacity={0.82}
                      >
                        <Text style={styles.orderReviewBtnText}>Review</Text>
                      </TouchableOpacity>
                    ) : orderStatus === 'confirmed' ? (
                      <TouchableOpacity
                        style={styles.orderCallBtn}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          triggerHaptic();
                          if (canCallBack && onCallBackOrder) {
                            onCallBackOrder(orderDetail);
                          } else {
                            onOpenOrderDetail?.(orderDetail);
                          }
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.orderCallBtnText}>
                          {canCallBack ? 'Call Back' : 'View'}
                        </Text>
                      </TouchableOpacity>
                    ) : null
                  ) : (
                    <TouchableOpacity
                      style={styles.orderCallBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        triggerHaptic();
                        if (canCallBack && onCallBackOrder) {
                          onCallBackOrder(orderDetail);
                        } else {
                          onOpenOrderDetail?.(orderDetail);
                        }
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.orderCallBtnText}>
                        {canCallBack ? 'Call Back' : 'View'}
                      </Text>
                    </TouchableOpacity>
                  )}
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

            // 2. ORDER NOTIFICATION (buyer-side status update OR seller-side incoming order)
            if (type === 'order') {
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const listingTitle = sanitizeListingTitle(
                payload.listingTitle || matchedListing?.title,
                'your product'
              );
              const actorId = notif.actor_id ? String(notif.actor_id) : '';
              const buyerStatusUpdate = payload.orderStatus
                ? String(payload.orderStatus).toLowerCase()
                : '';

              if (
                buyerStatusUpdate === 'confirmed' ||
                buyerStatusUpdate === 'completed' ||
                buyerStatusUpdate === 'declined'
              ) {
                const statusPill = getOrderStatusPillStyle(
                  buyerStatusUpdate as OrderStatus,
                  isDark
                );
                const sellerId =
                  actorId || (payload.sellerId ? String(payload.sellerId) : '');
                const sellerActor = sellerId ? sellerById.get(sellerId) : null;
                const sellerName = sanitizeDisplayName(
                  payload.actorName || sellerActor?.full_name || 'Seller',
                  'Seller'
                );
                const sellerAvatar =
                  payload.actorAvatar || sellerActor?.avatar_url || null;
                const productImage =
                  payload.listingImage ||
                  getListingCover(matchedListing) ||
                  orderImageByTitle.get(String(listingTitle).toLowerCase().trim()) ||
                  null;
                const totalPriceNum =
                  typeof payload.priceTzs === 'number' && payload.priceTzs > 0
                    ? payload.priceTzs
                    : matchedListing?.price_tzs
                      ? Number(matchedListing.price_tzs)
                      : null;
                const priceLabel = totalPriceNum ? formatTzs(totalPriceNum) : '';

                const buyerOrderDetail: OrderDetailData = {
                  id: payload.orderId ? String(payload.orderId) : String(notif.id),
                  leadId: payload.orderId ? String(payload.orderId) : null,
                  viewerRole: 'buyer',
                  orderStatus: buyerStatusUpdate as OrderStatus,
                  isDirectOrder: true,
                  itemTitle: listingTitle,
                  priceLabel,
                  unitPriceNum: totalPriceNum,
                  totalPriceNum,
                  quantity: 1,
                  fulfillment: null,
                  productImage,
                  listingId: listingId || null,
                  matchedListing: matchedListing || null,
                  buyerId: null,
                  buyerName: '',
                  buyerAvatar: null,
                  buyerPhone: null,
                  sellerId: sellerId || null,
                  sellerName,
                  sellerAvatar,
                  sellerPhone:
                    sellerActor?.phone || sellerActor?.whatsapp_phone || null,
                  sellerVerified: Boolean(sellerActor?.is_verified),
                  sellerLocation: sellerActor?.location || null,
                  sellerObj:
                    sellerActor ||
                    (sellerId
                      ? {
                          id: sellerId,
                          full_name: sellerName,
                          avatar_url: sellerAvatar,
                        }
                      : null),
                  location:
                    matchedListing?.location || sellerActor?.location || null,
                  quickTags: [],
                  buyerNote: null,
                  timeLabel: timeStr,
                  notifForFallback: notif,
                };

                return (
                  <TouchableOpacity
                    key={entry.id}
                    style={[styles.instaRow, unreadBg]}
                    activeOpacity={0.78}
                    onPress={() => {
                      triggerHaptic();
                      if (onOpenOrderDetail) {
                        onOpenOrderDetail({
                          ...buyerOrderDetail,
                          autoOpenRating: false,
                        });
                      } else {
                        onPressNotification?.(notif);
                      }
                    }}
                  >
                    {productImage ? (
                      <Image
                        source={{ uri: productImage }}
                        style={styles.productThumbLeft}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : sellerAvatar ? (
                      <Image
                        source={{ uri: sellerAvatar }}
                        style={styles.avatarLeft}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View style={styles.neutralIconCircleLeft}>
                        <Ionicons
                          name="bag-handle-outline"
                          size={20}
                          color={colors.textPrimary}
                        />
                      </View>
                    )}

                    <View style={styles.rowTextColumn}>
                      <Text style={styles.rowInlineTextNested} numberOfLines={3}>
                        {notif.body}{' '}
                        <Text style={styles.rowTimeText}>{timeStr}</Text>
                      </Text>
                      {statusPill && (
                        <View
                          style={[
                            styles.inlineStatusPill,
                            { backgroundColor: statusPill.bg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.inlineStatusPillText,
                              { color: statusPill.color },
                            ]}
                          >
                            {statusPill.label}
                          </Text>
                        </View>
                      )}
                    </View>

                    <TouchableOpacity
                      style={styles.orderCallBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        triggerHaptic();
                        if (onOpenOrderDetail) {
                          onOpenOrderDetail({
                            ...buyerOrderDetail,
                            autoOpenRating: buyerStatusUpdate === 'completed',
                          });
                        } else {
                          onPressNotification?.(notif);
                        }
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.orderCallBtnText}>
                        {buyerStatusUpdate === 'completed' ? 'Rate' : 'View'}
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              }

              const buyerPhoneRaw = payload.buyerPhone ? String(payload.buyerPhone).trim() : null;
              const buyerFromId = actorId ? sellerById.get(actorId) : null;
              const buyerFromPhone = buyerPhoneRaw
                ? sellerByPhone.get(normalizePhoneMatchKey(buyerPhoneRaw))
                : null;
              const matchedBuyer = buyerFromId || buyerFromPhone || null;
              const buyerName = sanitizeDisplayName(
                payload.buyerName || matchedBuyer?.full_name || 'A buyer',
                'A buyer'
              );
              const buyerAvatar = payload.actorAvatar || matchedBuyer?.avatar_url || null;
              const productImage =
                payload.listingImage ||
                getListingCover(matchedListing) ||
                orderImageByTitle.get(String(listingTitle).toLowerCase().trim()) ||
                null;
              const totalPriceNum =
                typeof payload.priceTzs === 'number' && payload.priceTzs > 0
                  ? payload.priceTzs
                  : null;
              const priceLabel = totalPriceNum ? formatTzs(totalPriceNum) : '';
              const resolvedBuyerPhone =
                buyerPhoneRaw || matchedBuyer?.phone || matchedBuyer?.whatsapp_phone || null;

              const orderDetail: OrderDetailData = {
                id: String(notif.id),
                leadId: payload.orderId ? String(payload.orderId) : null,
                orderStatus: 'pending',
                isDirectOrder: true,
                itemTitle: listingTitle,
                priceLabel,
                unitPriceNum: totalPriceNum,
                totalPriceNum,
                quantity: 1,
                fulfillment: null,
                productImage,
                listingId: listingId || null,
                matchedListing: matchedListing || null,
                buyerId: matchedBuyer?.id ? String(matchedBuyer.id) : actorId || null,
                buyerName,
                buyerAvatar,
                buyerPhone: resolvedBuyerPhone,
                buyerVerified: Boolean(matchedBuyer?.is_verified),
                buyerLocation: matchedBuyer?.location || null,
                buyerObj: matchedBuyer || null,
                location: matchedListing?.location || null,
                quickTags: [],
                buyerNote: notif.body || null,
                timeLabel: timeStr,
                notifForFallback: notif,
              };

              const canCallBack = Boolean(orderDetail.buyerPhone || orderDetail.buyerId);

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    onOpenOrderDetail?.(orderDetail);
                  }}
                >
                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : buyerAvatar ? (
                    <Image
                      source={{ uri: buyerAvatar }}
                      style={styles.avatarLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={styles.neutralIconCircleLeft}>
                      <Ionicons name="bag-handle-outline" size={20} color={colors.textPrimary} />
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
                    style={styles.orderReviewBtn}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      onOpenOrderDetail?.(orderDetail);
                    }}
                    activeOpacity={0.82}
                  >
                    <Text style={styles.orderReviewBtnText}>Review</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }

            // 2b. MISSED CALL NOTIFICATION
            if (type === 'call') {
              const actorId = notif.actor_id ? String(notif.actor_id) : '';
              const matchedCaller = actorId
                ? sellerById.get(actorId)
                : payload.actorPhone
                ? sellerByPhone.get(normalizePhoneMatchKey(payload.actorPhone))
                : null;
              const callerAvatar = payload.actorAvatar || matchedCaller?.avatar_url || null;
              const callerName = sanitizeDisplayName(
                payload.actorName || matchedCaller?.full_name || 'A buyer',
                'A buyer'
              );
              const callerPhone =
                payload.actorPhone || matchedCaller?.phone || matchedCaller?.whatsapp_phone || null;
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);

              const callBackData: OrderDetailData = {
                id: String(notif.id),
                orderStatus: 'pending',
                isDirectOrder: false,
                itemTitle: sanitizeListingTitle(
                  payload.listingTitle || matchedListing?.title,
                  'NIA Voice Call'
                ),
                priceLabel: matchedListing?.price_tzs ? formatTzs(matchedListing.price_tzs) : '',
                unitPriceNum: null,
                totalPriceNum: null,
                quantity: 1,
                fulfillment: null,
                productImage,
                listingId: listingId || null,
                matchedListing: matchedListing || null,
                buyerId: matchedCaller?.id ? String(matchedCaller.id) : actorId || null,
                buyerName: callerName,
                buyerAvatar: callerAvatar,
                buyerPhone: callerPhone,
                buyerVerified: Boolean(matchedCaller?.is_verified),
                buyerLocation: matchedCaller?.location || null,
                buyerObj: matchedCaller || null,
                location: null,
                quickTags: [],
                buyerNote: notif.body || null,
                timeLabel: timeStr,
                notifForFallback: notif,
              };
              const canCallBack = Boolean(callBackData.buyerPhone || callBackData.buyerId);

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={() => {
                    triggerHaptic();
                    if (canCallBack && onCallBackOrder) {
                      onCallBackOrder(callBackData);
                    } else {
                      onPressNotification?.(notif);
                    }
                  }}
                >
                  {callerAvatar ? (
                    <Image
                      source={{ uri: callerAvatar }}
                      style={styles.avatarLeft}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <DefaultUserAvatar size={44} />
                  )}

                  <Text style={styles.rowInlineText} numberOfLines={3}>
                    {notif.body || `${callerName} tried calling you.`}{' '}
                    <Text style={styles.rowTimeText}>{timeStr}</Text>
                  </Text>

                  {canCallBack && (
                    <TouchableOpacity
                      style={styles.orderCallBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        triggerHaptic();
                        onCallBackOrder?.(callBackData);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.orderCallBtnText}>Call Back</Text>
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              );
            }

            // 3. REVIEW NOTIFICATION (reviewer avatar left | stars + preview | thumbnail or View)
            if (type === 'review') {
              const actorId = notif.actor_id ? String(notif.actor_id) : '';
              const sellerObj =
                (actorId ? sellerById.get(actorId) : null) ||
                (payload.actorPhone
                  ? sellerByPhone.get(normalizePhoneMatchKey(payload.actorPhone))
                  : null) ||
                null;
              const actorAvatar = payload.actorAvatar || sellerObj?.avatar_url || null;
              const reviewerName = sanitizeDisplayName(
                payload.actorName ||
                  sellerObj?.full_name ||
                  parseReviewerNameFromBody(notif.body) ||
                  'A buyer',
                'A buyer'
              );
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);
              const listingTitle =
                payload.listingTitle || matchedListing?.title
                  ? sanitizeListingTitle(
                      payload.listingTitle || matchedListing?.title,
                      ''
                    ) || null
                  : null;
              const listingPriceRaw =
                matchedListing?.price_tzs ?? matchedListing?.price ?? null;
              const listingPriceNum =
                typeof listingPriceRaw === 'number' && listingPriceRaw > 0
                  ? listingPriceRaw
                  : parseInt(String(listingPriceRaw ?? '').replace(/[^0-9]/g, ''), 10) ||
                    null;

              const rawRating =
                typeof payload.rating === 'number' && payload.rating > 0
                  ? payload.rating
                  : parseRatingFromText(notif.title, notif.body);
              const resolvedRating =
                rawRating && rawRating >= 1 && rawRating <= 5
                  ? Math.round(rawRating)
                  : null;
              const previewNote =
                (payload.reviewComment
                  ? String(payload.reviewComment).replace(/\s*\n+\s*/g, ' · ').trim()
                  : null) || extractReviewPreview(notif.body, reviewerName);

              const reviewDetail: ReviewDetailData = {
                id: String(notif.id),
                reviewId: payload.reviewId ? String(payload.reviewId) : null,
                sellerId: currentSellerId || (notif.recipient_id ? String(notif.recipient_id) : null),
                listingId: listingId || null,
                matchedListing: matchedListing || null,
                itemTitle: listingTitle,
                priceLabel: listingPriceNum ? formatTzs(listingPriceNum) : null,
                productImage,
                rating: resolvedRating,
                comment: payload.reviewComment
                  ? String(payload.reviewComment)
                  : previewNote,
                reviewerId: sellerObj?.id ? String(sellerObj.id) : actorId || null,
                reviewerName,
                reviewerAvatar: actorAvatar,
                reviewerVerified: Boolean(sellerObj?.is_verified),
                reviewerLocation: sellerObj?.location || null,
                reviewerObj: sellerObj || null,
                timeLabel: timeStr,
                createdAt: notif.created_at || null,
                notifForFallback: notif,
              };

              const handleOpenReview = () => {
                triggerHaptic();
                if (onOpenReviewDetail) {
                  onOpenReviewDetail(reviewDetail);
                } else {
                  onPressNotification?.(notif);
                }
              };

              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.instaRow, unreadBg]}
                  activeOpacity={0.78}
                  onPress={handleOpenReview}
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

                  <View style={styles.rowTextColumn}>
                    <Text style={styles.rowInlineTextNested} numberOfLines={2}>
                      <Text style={styles.rowBoldText}>{reviewerName}</Text>
                      {listingTitle ? (
                        <>
                          {' reviewed '}
                          <Text style={styles.rowBoldText}>{listingTitle}</Text>
                          {'. '}
                        </>
                      ) : (
                        ' rated your store. '
                      )}
                      <Text style={styles.rowTimeText}>{timeStr}</Text>
                    </Text>

                    {(resolvedRating !== null || Boolean(previewNote)) && (
                      <View style={styles.reviewMetaRow}>
                        {resolvedRating !== null && (
                          <View style={styles.reviewStarPill}>
                            <Ionicons name="star" size={11} color="#F59E0B" />
                            <Text style={styles.reviewStarPillText}>
                              {resolvedRating}
                            </Text>
                          </View>
                        )}
                        {Boolean(previewNote) && (
                          <Text style={styles.reviewPreviewText} numberOfLines={1}>
                            &ldquo;{previewNote}&rdquo;
                          </Text>
                        )}
                      </View>
                    )}
                  </View>

                  {productImage ? (
                    <Image
                      source={{ uri: productImage }}
                      style={styles.productThumbRight}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <TouchableOpacity
                      style={styles.orderCallBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        handleOpenReview();
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.orderCallBtnText}>View</Text>
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              );
            }

            // 4. BOOST NOTIFICATION (real product image on left | straight inline copy)
            if (type === 'boost') {
              const listingId = payload.listingId ? String(payload.listingId) : '';
              const matchedListing = listingId ? listingById.get(listingId) : null;
              const productImage = payload.listingImage || getListingCover(matchedListing);
              const listingTitle = sanitizeListingTitle(
                payload.listingTitle || matchedListing?.title,
                'Your listing'
              );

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

            // 5. WALLET NOTIFICATION (branded coin icon left | Option 3 copy | View button)
            if (type === 'wallet') {
              const resolvedCoins =
                typeof payload.coinsAmount === 'number' && payload.coinsAmount > 0
                  ? Math.round(payload.coinsAmount)
                  : parseCoinsAmountFromBody(notif.body);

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
                  <Image
                    source={NIA_COIN_SVG}
                    style={styles.coinIconLeft}
                    contentFit="contain"
                  />

                  {resolvedCoins !== null ? (
                    <Text style={styles.rowInlineText} numberOfLines={3}>
                      {'New '}
                      <Text style={styles.rowBoldText}>
                        {`${resolvedCoins.toLocaleString()} Nia Coins`}
                      </Text>
                      {' added to your wallet. '}
                      <Text style={styles.rowTimeText}>{timeStr}</Text>
                    </Text>
                  ) : (
                    <Text style={styles.rowInlineText} numberOfLines={3}>
                      {notif.body || notif.title}{' '}
                      <Text style={styles.rowTimeText}>{timeStr}</Text>
                    </Text>
                  )}

                  <TouchableOpacity
                    style={styles.orderCallBtn}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      onPressNotification?.(notif);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.orderCallBtnText}>View</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }

            // 6. VERIFICATION / SYSTEM (clean inline row)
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
            New orders, followers, and reviews will appear here in real time.
          </Text>
        </View>
      )}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    scrollContent: {
      paddingTop: 4,
    },
    notificationsHeaderCard: {
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 10,
      backgroundColor: colors.bg,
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
    coinIconLeft: {
      width: 44,
      height: 44,
    },
    neutralIconCircleLeft: {
      width: 46,
      height: 46,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowInlineText: {
      flex: 1,
      fontSize: 13.5,
      lineHeight: 18.5,
      color: colors.textPrimary,
    },
    rowInlineTextNested: {
      fontSize: 13.5,
      lineHeight: 18.5,
      color: colors.textPrimary,
    },
    rowTextColumn: {
      flex: 1,
      justifyContent: 'center',
    },
    inlineStatusPill: {
      alignSelf: 'flex-start',
      marginTop: 5,
      paddingHorizontal: 8,
      paddingVertical: 2.5,
      borderRadius: 10,
    },
    inlineStatusPillText: {
      fontSize: 11,
      fontWeight: '700',
    },
    reviewMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 5,
      gap: 7,
    },
    reviewStarPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 10,
      backgroundColor: isDark
        ? 'rgba(245, 158, 11, 0.2)'
        : 'rgba(245, 158, 11, 0.14)',
    },
    reviewStarPillText: {
      fontSize: 11,
      fontWeight: '800',
      color: isDark ? '#FBBF24' : '#D97706',
    },
    reviewPreviewText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textSecondary,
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
    orderReviewBtn: {
      backgroundColor: colors.primaryBg,
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 82,
    },
    orderReviewBtnText: {
      color: colors.primaryText,
      fontSize: 12.5,
      fontWeight: '700',
    },
    orderCallBtn: {
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.45)' : '#0F172A',
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 82,
    },
    orderCallBtnText: {
      color: colors.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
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
