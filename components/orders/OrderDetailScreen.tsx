import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { supabase } from '../../lib/core/supabase';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';
import {
  InAppNotificationRow,
  sendPushNotification,
} from '../../lib/notifications/pushService';
import { normalizeOrderStatus, OrderStatus } from '../../lib/commerce/orderStatusStore';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { OnlineDot } from '../common/OnlineDot';
import { useUserPresence } from '../../lib/presence/presenceContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ORDER_RATING_TAGS = [
  'Fast response',
  'Item as described',
  'Smooth delivery',
  'Great price',
  'Friendly seller',
] as const;

const parseBuyerLeadNotes = (rawNotes?: string | null) => {
  let quantity = 1;
  let fulfillment: 'Pickup' | 'Delivery' | null = null;
  let quickTags: string[] = [];
  const noteParts: string[] = [];

  if (!rawNotes) {
    return { quantity, fulfillment, quickTags, customNote: null as string | null };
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

    if (/^Buyer:\s*/i.test(seg)) continue;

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
    quickTags,
    customNote: noteParts.length > 0 ? noteParts.join(' · ') : null,
  };
};

export interface OrderDetailData {
  id: string;
  leadId?: string | null;
  viewerRole?: 'seller' | 'buyer';
  autoOpenRating?: boolean;
  orderStatus: OrderStatus;
  isDirectOrder: boolean;
  itemTitle: string;
  priceLabel: string;
  unitPriceNum: number | null;
  totalPriceNum: number | null;
  quantity: number;
  fulfillment: 'Pickup' | 'Delivery' | null;
  productImage: string | null;
  listingId: string | null;
  matchedListing?: any | null;
  buyerId: string | null;
  buyerName: string;
  buyerAvatar: string | null;
  buyerPhone: string | null;
  buyerVerified?: boolean;
  buyerLocation?: string | null;
  buyerObj?: any | null;
  sellerId?: string | null;
  sellerName?: string | null;
  sellerAvatar?: string | null;
  sellerPhone?: string | null;
  sellerVerified?: boolean;
  sellerLocation?: string | null;
  sellerObj?: any | null;
  location: string | null;
  quickTags: string[];
  buyerNote: string | null;
  timeLabel: string;
  notifForFallback?: InAppNotificationRow;
}

interface OrderDetailScreenProps {
  visible: boolean;
  order: OrderDetailData | null;
  currentSeller?: SellerProfile | null;
  hasOverlayAbove?: boolean;
  isUpdatingStatus?: boolean;
  onClose: () => void;
  onCallBack: (order: OrderDetailData) => void;
  onUpdateStatus?: (
    order: OrderDetailData,
    nextStatus: 'confirmed' | 'completed' | 'declined'
  ) => void;
  onViewPost?: (order: OrderDetailData) => void;
  onOpenBuyerProfile?: (buyer: any) => void;
  onReviewSubmitted?: (order: OrderDetailData, rating: number) => void;
}

const formatTzs = (amount: number): string => `${amount.toLocaleString()} TZS`;

const getStatusBadgeStyle = (
  status: OrderStatus,
  isDark: boolean
): { label: string; bg: string; color: string } => {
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
      return {
        label: 'Pending',
        bg: isDark ? 'rgba(249, 115, 22, 0.22)' : 'rgba(249, 115, 22, 0.14)',
        color: isDark ? '#FB923C' : '#EA580C',
      };
  }
};

/**
 * Full-page right-to-left Order Details screen matching NIA's Checkout and
 * Call Seller transitions. Parses buyer quantity, fulfillment, tags, and notes
 * into a clean structured seller view with a single Call Back CTA.
 */
export const OrderDetailScreen: React.FC<OrderDetailScreenProps> = ({
  visible,
  order,
  currentSeller = null,
  hasOverlayAbove = false,
  isUpdatingStatus = false,
  onClose,
  onCallBack,
  onUpdateStatus,
  onViewPost,
  onOpenBuyerProfile,
  onReviewSubmitted,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [isMounted, setIsMounted] = useState(false);
  const [renderedOrder, setRenderedOrder] = useState<OrderDetailData | null>(order);
  const [showDeclineConfirm, setShowDeclineConfirm] = useState(false);
  const [showRatingSheet, setShowRatingSheet] = useState(false);
  const [selectedRating, setSelectedRating] = useState(0);
  const [selectedRatingTags, setSelectedRatingTags] = useState<string[]>([]);
  const [ratingReview, setRatingReview] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [submittedRating, setSubmittedRating] = useState<number | null>(null);

  const anim = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hasOverlayAboveRef = useRef(hasOverlayAbove);
  hasOverlayAboveRef.current = hasOverlayAbove;
  const showDeclineConfirmRef = useRef(showDeclineConfirm);
  showDeclineConfirmRef.current = showDeclineConfirm;
  const showRatingSheetRef = useRef(showRatingSheet);
  showRatingSheetRef.current = showRatingSheet;

  useEffect(() => {
    if (!visible) {
      setShowDeclineConfirm(false);
      setShowRatingSheet(false);
      setSelectedRating(0);
      setSelectedRatingTags([]);
      setRatingReview('');
      setSubmittedRating(null);
    }
  }, [visible, order?.id]);

  useEffect(() => {
    if (order) {
      setRenderedOrder(order);
    }
  }, [order]);

  // Hydrate buyer order details from buyer_leads & check existing seller review
  useEffect(() => {
    if (!visible || !order || order.viewerRole !== 'buyer') return;
    let active = true;

    const leadId = order.leadId ? String(order.leadId) : '';
    const sellerId = order.sellerId ? String(order.sellerId) : '';
    const listingId = order.listingId ? String(order.listingId) : '';

    void (async () => {
      let existingRating: number | null = null;
      if (sellerId && currentSeller?.id) {
        try {
          let query = supabase
            .from('seller_reviews')
            .select('rating, reviewer_phone, reviewer_name')
            .eq('seller_id', sellerId);
          if (listingId) {
            query = query.eq('listing_id', listingId);
          }
          const { data: reviewRows } = await query.limit(25);
          if (Array.isArray(reviewRows)) {
            const myPhone = String(
              currentSeller.phone || currentSeller.whatsapp_phone || ''
            ).trim();
            const myName = sanitizeDisplayName(currentSeller.full_name, '').toLowerCase();
            const match = reviewRows.find((r: any) => {
              const rp = String(r?.reviewer_phone || '').trim();
              const rn = String(r?.reviewer_name || '').trim().toLowerCase();
              return (myPhone && rp === myPhone) || (myName && rn === myName);
            });
            if (match && typeof match.rating === 'number') {
              existingRating = match.rating;
            }
          }
        } catch {}
      }

      if (active && existingRating !== null) {
        setSubmittedRating(existingRating);
      }

      if (leadId) {
        try {
          const { data: leadRow } = await supabase
            .from('buyer_leads')
            .select('id, order_status, buyer_notes, budget_tzs, location, created_at')
            .eq('id', leadId)
            .maybeSingle();

          if (active && leadRow) {
            const parsed = parseBuyerLeadNotes(leadRow.buyer_notes);
            const liveStatus = normalizeOrderStatus(leadRow.order_status);
            const totalNum =
              typeof leadRow.budget_tzs === 'number' && leadRow.budget_tzs > 0
                ? leadRow.budget_tzs
                : order.totalPriceNum;
            const unitNum =
              totalNum && parsed.quantity > 0
                ? Math.round(totalNum / parsed.quantity)
                : order.unitPriceNum;
            const cleanedLoc = leadRow.location
              ? String(leadRow.location)
                  .replace(/^(Meet & )?Pickup\s*\((.+)\)$/i, '$2')
                  .trim()
              : order.location;

            setRenderedOrder((prev) =>
              prev && prev.id === order.id
                ? {
                    ...prev,
                    orderStatus: liveStatus,
                    quantity: parsed.quantity,
                    fulfillment: parsed.fulfillment || prev.fulfillment,
                    quickTags:
                      parsed.quickTags.length > 0 ? parsed.quickTags : prev.quickTags,
                    buyerNote: parsed.customNote || prev.buyerNote,
                    totalPriceNum: totalNum,
                    unitPriceNum: unitNum,
                    priceLabel: totalNum ? formatTzs(totalNum) : prev.priceLabel,
                    location:
                      cleanedLoc && cleanedLoc.toLowerCase() !== 'pickup'
                        ? cleanedLoc
                        : prev.location,
                  }
                : prev
            );
          }
        } catch {}
      }

      if (
        active &&
        order.autoOpenRating &&
        order.orderStatus === 'completed' &&
        existingRating === null
      ) {
        setShowRatingSheet(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [
    visible,
    order?.id,
    order?.viewerRole,
    order?.leadId,
    order?.sellerId,
    order?.listingId,
    order?.autoOpenRating,
    order?.orderStatus,
    currentSeller?.id,
  ]);

  useEffect(() => {
    if (visible && order) {
      setIsMounted(true);
      anim.stopAnimation();
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (isMounted) {
      anim.stopAnimation();
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          setRenderedOrder(null);
        }
      });
    }
  }, [visible, order?.id, anim, isMounted]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hasOverlayAboveRef.current) return false;
      if (showRatingSheetRef.current) {
        setShowRatingSheet(false);
        return true;
      }
      if (showDeclineConfirmRef.current) {
        setShowDeclineConfirm(false);
        return true;
      }
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !hasOverlayAboveRef.current &&
        !showDeclineConfirmRef.current &&
        !showRatingSheetRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        anim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          Animated.timing(anim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              setRenderedOrder(null);
              onCloseRef.current();
            }
          });
        } else {
          Animated.timing(anim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(anim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const counterpartyPresenceId =
    visible && renderedOrder
      ? renderedOrder.viewerRole === 'buyer'
        ? renderedOrder.sellerId || null
        : renderedOrder.buyerId || null
      : null;
  const counterpartyPresence = useUserPresence(counterpartyPresenceId);

  if (!isMounted || !renderedOrder) return null;

  const activeOrder = renderedOrder;
  const isBuyerView = activeOrder.viewerRole === 'buyer';
  const counterpartyName = sanitizeDisplayName(
    isBuyerView ? activeOrder.sellerName || 'Seller' : activeOrder.buyerName,
    isBuyerView ? 'Seller' : 'Buyer'
  );
  const counterpartyAvatar = isBuyerView
    ? activeOrder.sellerAvatar || null
    : activeOrder.buyerAvatar;
  const counterpartyVerified = isBuyerView
    ? Boolean(activeOrder.sellerVerified)
    : Boolean(activeOrder.buyerVerified);
  const counterpartyLocation = isBuyerView
    ? activeOrder.sellerLocation || null
    : activeOrder.buyerLocation || activeOrder.buyerPhone || null;
  const counterpartyObj = isBuyerView
    ? activeOrder.sellerObj ||
      (activeOrder.sellerId
        ? {
            id: activeOrder.sellerId,
            full_name: counterpartyName,
            avatar_url: counterpartyAvatar,
            phone: activeOrder.sellerPhone || null,
            is_verified: counterpartyVerified,
            location: counterpartyLocation,
          }
        : null)
    : activeOrder.buyerObj;

  const canViewPost = Boolean(
    activeOrder.matchedListing || activeOrder.listingId || activeOrder.notifForFallback
  );
  const canViewCounterparty = Boolean(counterpartyObj && onOpenBuyerProfile);
  const canCallBack = isBuyerView
    ? Boolean(activeOrder.sellerPhone || activeOrder.sellerId)
    : Boolean(activeOrder.buyerPhone || activeOrder.buyerId);
  const canManageStatus =
    !isBuyerView &&
    activeOrder.isDirectOrder &&
    Boolean(activeOrder.leadId) &&
    Boolean(onUpdateStatus);
  const statusBadge = getStatusBadgeStyle(activeOrder.orderStatus, isDark);
  const buyerDisplayName = counterpartyName;

  const handleToggleRatingTag = (tag: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedRatingTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmitOrderRating = async () => {
    if (selectedRating < 1 || isSubmittingRating) return;
    const sellerId = activeOrder.sellerId ? String(activeOrder.sellerId) : '';
    if (!sellerId) {
      Alert.alert('Missing Seller', 'Could not identify the seller to review.');
      return;
    }

    setIsSubmittingRating(true);
    Keyboard.dismiss();
    try {
      const tagText =
        selectedRatingTags.length > 0 ? selectedRatingTags.join(' · ') : '';
      const noteText = ratingReview.trim();
      const combinedComment =
        tagText && noteText
          ? `${tagText}\n${noteText}`
          : noteText || tagText || null;

      const reviewerDisplayName = sanitizeDisplayName(
        currentSeller?.full_name,
        'Verified Buyer'
      );

      const { data: savedRow, error: insertError } = await supabase
        .from('seller_reviews')
        .insert({
          seller_id: sellerId,
          listing_id: activeOrder.listingId || null,
          rating: selectedRating,
          comment: combinedComment,
          reviewer_phone:
            currentSeller?.phone || currentSeller?.whatsapp_phone || null,
          reviewer_name: reviewerDisplayName,
        })
        .select('id')
        .maybeSingle();

      if (insertError) throw insertError;

      const ratingValue = selectedRating;
      setSubmittedRating(ratingValue);
      setShowRatingSheet(false);
      setSelectedRating(0);
      setSelectedRatingTags([]);
      setRatingReview('');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      onReviewSubmitted?.(activeOrder, ratingValue);

      void sendPushNotification({
        recipientSellerId: sellerId,
        actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
        type: 'review',
        channelId: 'social',
        sound: 'nia_notif.wav',
        title: `New ${ratingValue}★ Store Review`,
        body: noteText
          ? `${reviewerDisplayName}: "${noteText.slice(0, 90)}"`
          : tagText
            ? `${reviewerDisplayName}: "${tagText.slice(0, 90)}"`
            : `${reviewerDisplayName} rated your store ${ratingValue} stars.`,
        data: {
          type: 'review',
          route: activeOrder.listingId ? 'listing' : 'profile',
          listingId: activeOrder.listingId || undefined,
          listingTitle: sanitizeListingTitle(activeOrder.itemTitle, 'Product Item'),
          listingImage: activeOrder.productImage,
          sellerId,
          actorName: reviewerDisplayName,
          actorAvatar: currentSeller?.avatar_url || null,
          rating: ratingValue,
          reviewId: savedRow?.id ? String(savedRow.id) : undefined,
          reviewComment: combinedComment,
        },
      });
    } catch (err: any) {
      Alert.alert(
        'Submission Error',
        err?.message || 'Could not submit rating. Please try again.'
      );
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const unitBreakdown =
    activeOrder.quantity > 1 && activeOrder.unitPriceNum
      ? `${activeOrder.quantity} × ${formatTzs(activeOrder.unitPriceNum)}`
      : null;

  const hasBuyerNoteSection =
    activeOrder.quickTags.length > 0 || Boolean(activeOrder.buyerNote);

  const compactTiles: Array<{
    key: string;
    label: string;
    value?: string;
    isStatus?: boolean;
  }> = [];

  if (activeOrder.isDirectOrder) {
    compactTiles.push({ key: 'status', label: 'Status', isStatus: true });
  }
  if (activeOrder.fulfillment) {
    compactTiles.push({
      key: 'method',
      label: 'Method',
      value: activeOrder.fulfillment,
    });
  }
  if (activeOrder.isDirectOrder || activeOrder.quantity > 1) {
    compactTiles.push({
      key: 'quantity',
      label: 'Quantity',
      value: `${activeOrder.quantity} ${
        activeOrder.quantity === 1 ? 'item' : 'items'
      }`,
    });
  }
  compactTiles.push({
    key: 'received',
    label: isBuyerView ? 'Placed' : 'Received',
    value: activeOrder.timeLabel,
  });

  const makeFirstTileFull = compactTiles.length % 2 === 1;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, { opacity: anim }]}
      />

      <Animated.View
        {...edgeSwipeResponder.panHandlers}
        style={[
          styles.pageContainer,
          {
            transform: [
              {
                translateX: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [SCREEN_WIDTH, 0],
                }),
              },
            ],
          },
        ]}
      >
        <StatusBar style={colors.statusBar} />

        {/* Top Navigation Bar */}
        <View
          style={[
            styles.header,
            {
              paddingTop: Math.max(
                insets.top,
                Platform.OS === 'android' ? 36 : 48
              ),
            },
          ]}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onClose();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="chevron-back"
              size={26}
              color={colors.textPrimary}
            />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {activeOrder.isDirectOrder ? 'Order Details' : 'Buyer Inquiry'}
          </Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* 1. Product Header Row */}
          <View style={styles.productRow}>
            {activeOrder.productImage ? (
              <Image
                source={{ uri: activeOrder.productImage }}
                style={styles.productImage}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <View style={styles.productImagePlaceholder}>
                <Ionicons
                  name="bag-handle-outline"
                  size={30}
                  color={colors.textSecondary}
                />
              </View>
            )}

            <View style={styles.productMeta}>
              <Text style={styles.productTitle} numberOfLines={2}>
                {sanitizeListingTitle(activeOrder.itemTitle, 'Product Item')}
              </Text>
              {Boolean(unitBreakdown) && (
                <Text style={styles.productUnitBreakdown}>{unitBreakdown}</Text>
              )}
              {Boolean(activeOrder.priceLabel) && (
                <Text style={styles.productPrice}>{activeOrder.priceLabel}</Text>
              )}
              {canViewPost && onViewPost && (
                <TouchableOpacity
                  style={styles.viewPostBtn}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    onViewPost(activeOrder);
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={styles.viewPostText}>View Post</Text>
                  <Ionicons
                    name="chevron-forward"
                    size={14}
                    color={colors.textPrimary}
                    style={{ marginLeft: 2 }}
                  />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View style={styles.divider} />

          {/* 2. ORDER INFO */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>ORDER INFO</Text>

            <View style={styles.infoTilesGrid}>
              {compactTiles.map((tile, idx) => (
                <View
                  key={tile.key}
                  style={[
                    styles.infoTile,
                    makeFirstTileFull && idx === 0 && styles.infoTileFull,
                  ]}
                >
                  <Text style={styles.infoTileLabel} numberOfLines={1}>
                    {tile.label}
                  </Text>
                  {tile.isStatus ? (
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: statusBadge.bg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          { color: statusBadge.color },
                        ]}
                      >
                        {statusBadge.label}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.infoTileValue} numberOfLines={1}>
                      {tile.value}
                    </Text>
                  )}
                </View>
              ))}

              {Boolean(activeOrder.location) && (
                <View style={[styles.infoTile, styles.infoTileFull]}>
                  <Text style={styles.infoTileLabel} numberOfLines={1}>
                    Location
                  </Text>
                  <Text style={styles.infoTileValue} numberOfLines={2}>
                    {activeOrder.location}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* 3. BUYER NOTE (Tags + Custom Note) */}
          {hasBuyerNoteSection && (
            <>
              <View style={styles.divider} />
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>
                  {isBuyerView ? 'YOUR NOTE' : 'BUYER NOTE'}
                </Text>

                {activeOrder.quickTags.length > 0 && (
                  <View style={styles.tagsWrap}>
                    {activeOrder.quickTags.map((tag) => (
                      <View key={tag} style={styles.tagPill}>
                        <Text style={styles.tagPillText}>{tag}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {Boolean(activeOrder.buyerNote) && (
                  <View style={styles.noteBox}>
                    <Text style={styles.noteText}>{activeOrder.buyerNote}</Text>
                  </View>
                )}
              </View>
            </>
          )}

          <View style={styles.divider} />

          {/* 4. COUNTERPARTY (BUYER / SELLER) */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              {isBuyerView ? 'SELLER' : 'BUYER'}
            </Text>

            <TouchableOpacity
              style={styles.buyerRow}
              onPress={() => {
                if (canViewCounterparty) {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onOpenBuyerProfile?.(counterpartyObj);
                }
              }}
              disabled={!canViewCounterparty}
              activeOpacity={canViewCounterparty ? 0.78 : 1}
            >
              <View style={styles.counterpartyAvatarWrap}>
                {counterpartyAvatar ? (
                  <Image
                    source={{ uri: counterpartyAvatar }}
                    style={styles.buyerAvatar}
                    contentFit="cover"
                  />
                ) : (
                  <DefaultUserAvatar size={44} />
                )}
                {counterpartyPresence.isOnline && (
                  <OnlineDot size={11} borderColor={colors.bg} />
                )}
              </View>

              <View style={styles.buyerMeta}>
                <View style={styles.buyerNameRow}>
                  <Text style={styles.buyerName} numberOfLines={1}>
                    {counterpartyName}
                  </Text>
                  {counterpartyVerified && (
                    <Image
                      source={require('../../assets/black-badge.png')}
                      style={styles.verifiedBadge}
                      contentFit="contain"
                      tintColor={colors.logoTint}
                    />
                  )}
                </View>

                <Text style={styles.buyerSub} numberOfLines={1}>
                  {counterpartyPresence.label ? (
                    <>
                      <Text
                        style={
                          counterpartyPresence.isOnline
                            ? { color: colors.success, fontWeight: '700' }
                            : undefined
                        }
                      >
                        {counterpartyPresence.label}
                      </Text>
                      {canViewCounterparty ? ' · Tap to view profile' : ''}
                    </>
                  ) : canViewCounterparty ? (
                    'Tap to view profile'
                  ) : (
                    counterpartyLocation || (isBuyerView ? 'Seller' : 'Buyer')
                  )}
                </Text>
              </View>

              {canViewCounterparty && (
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.textMuted}
                />
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* Sticky Footer CTA */}
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 16) + 4 },
          ]}
        >
          {isBuyerView ? (
            activeOrder.orderStatus === 'completed' ? (
              <View style={styles.footerRow}>
                {submittedRating ? (
                  <View style={styles.ratedDonePill}>
                    <Ionicons name="star" size={16} color="#F59E0B" />
                    <Text style={styles.ratedDoneText}>
                      Rated {submittedRating}★
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.primaryRowBtn, { flex: 1.2 }]}
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      setShowRatingSheet(true);
                    }}
                    activeOpacity={0.86}
                  >
                    <Ionicons
                      name="star"
                      size={17}
                      color={colors.primaryText}
                    />
                    <Text style={styles.callBackText}>Rate Seller</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[
                    styles.secondaryOutlineRowBtn,
                    !canCallBack && styles.callBackBtnDisabled,
                  ]}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    onCallBack(activeOrder);
                  }}
                  disabled={!canCallBack}
                  activeOpacity={0.82}
                >
                  <Ionicons
                    name="call-outline"
                    size={17}
                    color={colors.textPrimary}
                  />
                  <Text style={styles.secondaryOutlineText}>Call Seller</Text>
                </TouchableOpacity>
              </View>
            ) : activeOrder.orderStatus === 'declined' ? (
              canViewPost && onViewPost ? (
                <TouchableOpacity
                  style={styles.callBackBtn}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    onViewPost(activeOrder);
                  }}
                  activeOpacity={0.86}
                >
                  <Ionicons
                    name="bag-handle-outline"
                    size={17}
                    color={colors.primaryText}
                  />
                  <Text style={styles.callBackText}>View Listing</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.terminalStatusRow}>
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={colors.textMuted}
                  />
                  <Text style={styles.terminalStatusText}>Order Declined</Text>
                </View>
              )
            ) : (
              <View style={styles.footerRow}>
                <TouchableOpacity
                  style={[
                    styles.primaryRowBtn,
                    { flex: 1.2 },
                    !canCallBack && styles.callBackBtnDisabled,
                  ]}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    onCallBack(activeOrder);
                  }}
                  disabled={!canCallBack}
                  activeOpacity={0.86}
                >
                  <Ionicons
                    name="call"
                    size={16}
                    color={colors.primaryText}
                  />
                  <Text style={styles.callBackText}>Call Seller</Text>
                </TouchableOpacity>

                {canViewPost && onViewPost && (
                  <TouchableOpacity
                    style={styles.secondaryOutlineRowBtn}
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      onViewPost(activeOrder);
                    }}
                    activeOpacity={0.82}
                  >
                    <Ionicons
                      name="bag-handle-outline"
                      size={17}
                      color={colors.textPrimary}
                    />
                    <Text style={styles.secondaryOutlineText}>View Listing</Text>
                  </TouchableOpacity>
                )}
              </View>
            )
          ) : canManageStatus && activeOrder.orderStatus === 'pending' ? (
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={[
                  styles.primaryRowBtn,
                  { flex: 1.2 },
                  isUpdatingStatus && styles.callBackBtnDisabled,
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onUpdateStatus?.(activeOrder, 'confirmed');
                }}
                disabled={isUpdatingStatus}
                activeOpacity={0.86}
              >
                {isUpdatingStatus ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <>
                    <Ionicons
                      name="checkmark"
                      size={18}
                      color={colors.primaryText}
                    />
                    <Text style={styles.callBackText}>Accept Order</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryOutlineRowBtn,
                  isUpdatingStatus && styles.callBackBtnDisabled,
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setShowDeclineConfirm(true);
                }}
                disabled={isUpdatingStatus}
                activeOpacity={0.82}
              >
                <Ionicons
                  name="close"
                  size={18}
                  color={colors.textPrimary}
                />
                <Text style={styles.secondaryOutlineText}>Decline</Text>
              </TouchableOpacity>
            </View>
          ) : canManageStatus && activeOrder.orderStatus === 'confirmed' ? (
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={[
                  styles.primaryRowBtn,
                  { flex: 1.2 },
                  (!canCallBack || isUpdatingStatus) && styles.callBackBtnDisabled,
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onCallBack(activeOrder);
                }}
                disabled={!canCallBack || isUpdatingStatus}
                activeOpacity={0.86}
              >
                <Ionicons
                  name="call"
                  size={16}
                  color={colors.primaryText}
                />
                <Text style={styles.callBackText}>Call Back</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryOutlineRowBtn,
                  isUpdatingStatus && styles.callBackBtnDisabled,
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onUpdateStatus?.(activeOrder, 'completed');
                }}
                disabled={isUpdatingStatus}
                activeOpacity={0.82}
              >
                {isUpdatingStatus ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <>
                    <Ionicons
                      name="checkmark-done"
                      size={18}
                      color={colors.textPrimary}
                    />
                    <Text style={styles.secondaryOutlineText}>Mark as Done</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ) : canManageStatus &&
            (activeOrder.orderStatus === 'completed' ||
              activeOrder.orderStatus === 'declined') ? (
            <View style={styles.terminalStatusRow}>
              <Ionicons
                name={
                  activeOrder.orderStatus === 'completed'
                    ? 'checkmark-circle'
                    : 'close-circle'
                }
                size={18}
                color={
                  activeOrder.orderStatus === 'completed'
                    ? '#059669'
                    : colors.textMuted
                }
              />
              <Text
                style={[
                  styles.terminalStatusText,
                  activeOrder.orderStatus === 'completed' && {
                    color: isDark ? '#34D399' : '#059669',
                  },
                ]}
              >
                {activeOrder.orderStatus === 'completed'
                  ? 'Order Completed'
                  : 'Order Declined'}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.callBackBtn,
                !canCallBack && styles.callBackBtnDisabled,
              ]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onCallBack(activeOrder);
              }}
              disabled={!canCallBack}
              activeOpacity={0.86}
            >
              <Ionicons
                name="call"
                size={16}
                color={colors.primaryText}
              />
              <Text style={styles.callBackText}>Call Back</Text>
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>

      <CenteredConfirmDialog
        inline={true}
        visible={showDeclineConfirm}
        title="Decline Order?"
        message={`${buyerDisplayName} will be notified that you couldn't fulfill this order for "${sanitizeListingTitle(activeOrder.itemTitle, 'this listing')}" right now.`}
        iconName="close-circle-outline"
        iconColor="#EF4444"
        confirmText="Decline"
        cancelText="Keep"
        isDestructive={true}
        onCancel={() => setShowDeclineConfirm(false)}
        onConfirm={() => {
          setShowDeclineConfirm(false);
          onUpdateStatus?.(activeOrder, 'declined');
        }}
      />

      {/* INLINE RATE SELLER SHEET (Buyer Order Flow) */}
      {showRatingSheet && (
        <View style={styles.ratingOverlay}>
          <TouchableWithoutFeedback
            onPress={() => {
              if (!isSubmittingRating) {
                Keyboard.dismiss();
                setShowRatingSheet(false);
              }
            }}
          >
            <View style={styles.ratingBackdrop} />
          </TouchableWithoutFeedback>

          <KeyboardAvoidingView behavior="padding" style={styles.ratingKbv}>
            <View
              style={[
                styles.ratingSheet,
                { paddingBottom: Math.max(insets.bottom, 18) + 6 },
              ]}
            >
              <View style={styles.ratingHandle} />
              <Text style={styles.ratingTitle}>Rate Seller</Text>
              <Text style={styles.ratingSub} numberOfLines={2}>
                How was your order of &ldquo;{sanitizeListingTitle(activeOrder.itemTitle, 'this listing')}&rdquo; with{' '}
                {counterpartyName}?
              </Text>

              {/* Star Selector */}
              <View style={styles.starsRow}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity
                    key={star}
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setSelectedRating(star);
                    }}
                    activeOpacity={0.75}
                    style={styles.starTapBtn}
                  >
                    <Ionicons
                      name={star <= selectedRating ? 'star' : 'star-outline'}
                      size={34}
                      color={star <= selectedRating ? '#F59E0B' : colors.textMuted}
                    />
                  </TouchableOpacity>
                ))}
              </View>

              {/* Quick Tags */}
              <View style={styles.ratingTagsWrap}>
                {ORDER_RATING_TAGS.map((tag) => {
                  const activeTag = selectedRatingTags.includes(tag);
                  return (
                    <TouchableOpacity
                      key={tag}
                      style={[
                        styles.ratingTagPill,
                        activeTag && styles.ratingTagPillActive,
                      ]}
                      onPress={() => handleToggleRatingTag(tag)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.ratingTagText,
                          activeTag && styles.ratingTagTextActive,
                        ]}
                      >
                        {tag}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Optional Review Text */}
              <TextInput
                style={styles.ratingInput}
                value={ratingReview}
                onChangeText={setRatingReview}
                placeholder="Write a review (optional)..."
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={300}
              />

              <TouchableOpacity
                style={[
                  styles.ratingSubmitBtn,
                  (selectedRating === 0 || isSubmittingRating) &&
                    styles.callBackBtnDisabled,
                ]}
                onPress={() => void handleSubmitOrderRating()}
                disabled={selectedRating === 0 || isSubmittingRating}
                activeOpacity={0.86}
              >
                {isSubmittingRating ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.ratingSubmitText}>Submit Review</Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 290,
      elevation: 290,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.32)',
    },
    pageContainer: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 12,
      backgroundColor: colors.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    scrollContent: {
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 28,
    },
    productRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    productImage: {
      width: 80,
      height: 80,
      borderRadius: 14,
      backgroundColor: colors.surface,
    },
    productImagePlaceholder: {
      width: 80,
      height: 80,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    productMeta: {
      flex: 1,
      marginLeft: 14,
      justifyContent: 'center',
    },
    productTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      lineHeight: 22,
    },
    productUnitBreakdown: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: 4,
    },
    productPrice: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 4,
    },
    viewPostBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      marginTop: 7,
      paddingVertical: 2,
    },
    viewPostText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: 18,
    },
    section: {
      width: '100%',
    },
    sectionLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      letterSpacing: 0.6,
      marginBottom: 10,
    },
    infoTilesGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    infoTile: {
      width: Math.floor((SCREEN_WIDTH - 40 - 10) / 2),
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingVertical: 11,
      paddingHorizontal: 13,
      borderWidth: 1,
      borderColor: colors.border,
      justifyContent: 'center',
    },
    infoTileFull: {
      width: '100%',
    },
    infoTileLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginBottom: 4,
    },
    infoTileValue: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      lineHeight: 19,
    },
    statusPill: {
      alignSelf: 'flex-start',
      paddingHorizontal: 10,
      paddingVertical: 3.5,
      borderRadius: 12,
    },
    statusPillText: {
      fontSize: 12.5,
      fontWeight: '700',
    },
    tagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 10,
    },
    tagPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tagPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    noteBox: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    noteText: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.textPrimary,
      lineHeight: 20,
    },
    buyerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
    },
    counterpartyAvatarWrap: {
      position: 'relative',
      width: 44,
      height: 44,
    },
    buyerAvatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    buyerMeta: {
      flex: 1,
      marginLeft: 12,
      marginRight: 8,
    },
    buyerNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    buyerName: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 14,
      height: 14,
      marginLeft: 5,
    },
    buyerSub: {
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 2,
    },
    footer: {
      paddingHorizontal: 20,
      paddingTop: 12,
      backgroundColor: colors.bg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    callBackBtn: {
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.16,
      shadowRadius: 6,
      elevation: 4,
    },
    callBackBtnDisabled: {
      opacity: 0.45,
      shadowOpacity: 0,
      elevation: 0,
    },
    callBackText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    primaryRowBtn: {
      flex: 1,
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.16,
      shadowRadius: 6,
      elevation: 4,
    },
    secondaryOutlineRowBtn: {
      flex: 1,
      height: 50,
      borderRadius: 25,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
      borderWidth: 1.5,
      borderColor: colors.textPrimary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    secondaryOutlineText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    terminalStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingVertical: 10,
    },
    terminalStatusText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    ratedDonePill: {
      flex: 1.2,
      height: 50,
      borderRadius: 25,
      backgroundColor: isDark
        ? 'rgba(16, 185, 129, 0.2)'
        : 'rgba(5, 150, 105, 0.12)',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    ratedDoneText: {
      fontSize: 15,
      fontWeight: '800',
      color: isDark ? '#34D399' : '#059669',
    },
    ratingOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 55,
      justifyContent: 'flex-end',
    },
    ratingBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0,0,0,0.52)',
    },
    ratingKbv: {
      justifyContent: 'flex-end',
    },
    ratingSheet: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopWidth: isDark ? 1 : 0,
      borderColor: colors.border,
    },
    ratingHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: 14,
    },
    ratingTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: 4,
    },
    ratingSub: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 16,
    },
    starsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      marginBottom: 18,
    },
    starTapBtn: {
      padding: 4,
    },
    ratingTagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: 8,
      marginBottom: 16,
    },
    ratingTagPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    ratingTagPillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    ratingTagText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    ratingTagTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    ratingInput: {
      minHeight: 78,
      maxHeight: 120,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.textPrimary,
      textAlignVertical: 'top',
      marginBottom: 16,
    },
    ratingSubmitBtn: {
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ratingSubmitText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
