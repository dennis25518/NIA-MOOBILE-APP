import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../lib/core/supabase';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import { InAppNotificationRow } from '../../lib/notifications/pushService';
import { RATING_LABELS, RATING_TAG_OPTIONS } from '../../types/marketplace';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const KNOWN_RATING_TAGS = new Set<string>(RATING_TAG_OPTIONS);

export interface ReviewDetailData {
  id: string;
  reviewId?: string | null;
  sellerId?: string | null;
  listingId?: string | null;
  matchedListing?: any | null;
  itemTitle?: string | null;
  priceLabel?: string | null;
  productImage?: string | null;
  rating: number | null;
  comment: string | null;
  reviewerId?: string | null;
  reviewerName: string;
  reviewerAvatar: string | null;
  reviewerVerified?: boolean;
  reviewerLocation?: string | null;
  reviewerObj?: any | null;
  timeLabel: string;
  createdAt?: string | null;
  notifForFallback?: InAppNotificationRow;
}

interface ReviewDetailScreenProps {
  visible: boolean;
  review: ReviewDetailData | null;
  hasOverlayAbove?: boolean;
  onClose: () => void;
  onViewPost?: (review: ReviewDetailData) => void;
  onOpenReviewerProfile?: (reviewer: any) => void;
}

const parseReviewComment = (
  raw?: string | null
): { highlightTags: string[]; noteText: string | null } => {
  const cleaned = String(raw || '').trim();
  if (!cleaned) {
    return { highlightTags: [], noteText: null };
  }

  const lines = cleaned.split(/\r?\n/);
  const firstLineParts = lines[0]
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);

  const isTagLine =
    firstLineParts.length > 0 &&
    firstLineParts.every((part) => KNOWN_RATING_TAGS.has(part));

  if (isTagLine) {
    const restNote = lines.slice(1).join('\n').trim();
    return {
      highlightTags: firstLineParts,
      noteText: restNote || null,
    };
  }

  return { highlightTags: [], noteText: cleaned };
};

/**
 * Full-page right-to-left Review Details screen matching OrderDetailScreen's
 * native slide transition and edge swipe-back gesture. Hydrates full comment &
 * rating from seller_reviews when older notifications lack complete details.
 */
export const ReviewDetailScreen: React.FC<ReviewDetailScreenProps> = ({
  visible,
  review,
  hasOverlayAbove = false,
  onClose,
  onViewPost,
  onOpenReviewerProfile,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [isMounted, setIsMounted] = useState(false);
  const [renderedReview, setRenderedReview] = useState<ReviewDetailData | null>(review);
  const [hydratedState, setHydratedState] = useState<{
    rating: number | null;
    comment: string | null;
    listingId: string | null;
  }>({
    rating: review?.rating ?? null,
    comment: review?.comment ?? null,
    listingId: review?.listingId ?? null,
  });
  const [isHydrating, setIsHydrating] = useState(false);

  const anim = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hasOverlayAboveRef = useRef(hasOverlayAbove);
  hasOverlayAboveRef.current = hasOverlayAbove;

  useEffect(() => {
    if (review) {
      setRenderedReview(review);
      setHydratedState({
        rating: review.rating ?? null,
        comment: review.comment ?? null,
        listingId: review.listingId ?? null,
      });
    }
  }, [review]);

  useEffect(() => {
    if (visible && review) {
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
          setRenderedReview(null);
        }
      });
    }
  }, [visible, review?.id, anim, isMounted]);

  // Hydrate complete rating & comment from seller_reviews for legacy or truncated alerts
  useEffect(() => {
    if (!visible || !review) return;
    const needsHydration =
      Boolean(review.reviewId) || !review.comment || !review.rating;
    if (!needsHydration) return;

    let cancelled = false;
    setIsHydrating(true);

    const runHydration = async () => {
      try {
        let matchedRow: any = null;

        if (review.reviewId) {
          const { data } = await supabase
            .from('seller_reviews')
            .select('*')
            .eq('id', review.reviewId)
            .maybeSingle();
          matchedRow = data || null;
        }

        if (!matchedRow && review.sellerId) {
          let query = supabase
            .from('seller_reviews')
            .select('*')
            .eq('seller_id', String(review.sellerId))
            .order('created_at', { ascending: false })
            .limit(20);

          if (review.listingId) {
            query = query.eq('listing_id', String(review.listingId));
          }

          const { data: candidates } = await query;
          if (Array.isArray(candidates) && candidates.length > 0) {
            const targetName = String(review.reviewerName || '')
              .trim()
              .toLowerCase();
            const targetTs = review.createdAt
              ? new Date(review.createdAt).getTime()
              : 0;

            matchedRow =
              candidates.find((row: any) => {
                const rowName = String(row?.reviewer_name || '')
                  .trim()
                  .toLowerCase();
                const nameMatches =
                  Boolean(targetName && rowName) &&
                  (rowName === targetName ||
                    rowName.includes(targetName) ||
                    targetName.includes(rowName));
                if (nameMatches && targetTs > 0 && row?.created_at) {
                  const rowTs = new Date(row.created_at).getTime();
                  if (Math.abs(rowTs - targetTs) <= 10 * 60 * 1000) {
                    return true;
                  }
                }
                return false;
              }) ||
              candidates.find((row: any) => {
                const rowName = String(row?.reviewer_name || '')
                  .trim()
                  .toLowerCase();
                return Boolean(
                  targetName &&
                    rowName &&
                    (rowName === targetName ||
                      rowName.includes(targetName) ||
                      targetName.includes(rowName))
                );
              }) ||
              (targetTs > 0
                ? candidates.find((row: any) => {
                    if (!row?.created_at) return false;
                    return (
                      Math.abs(new Date(row.created_at).getTime() - targetTs) <=
                      10 * 60 * 1000
                    );
                  })
                : null);
          }
        }

        if (!cancelled && matchedRow) {
          setHydratedState({
            rating:
              typeof matchedRow.rating === 'number' && matchedRow.rating > 0
                ? matchedRow.rating
                : review.rating ?? null,
            comment: matchedRow.comment
              ? String(matchedRow.comment)
              : review.comment ?? null,
            listingId: matchedRow.listing_id
              ? String(matchedRow.listing_id)
              : review.listingId ?? null,
          });
        }
      } catch {
      } finally {
        if (!cancelled) {
          setIsHydrating(false);
        }
      }
    };

    void runHydration();
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    review?.id,
    review?.reviewId,
    review?.sellerId,
    review?.listingId,
    review?.reviewerName,
    review?.createdAt,
  ]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hasOverlayAboveRef.current) return false;
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !hasOverlayAboveRef.current &&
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
              setRenderedReview(null);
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

  if (!isMounted || !renderedReview) return null;

  const activeReview: ReviewDetailData = {
    ...renderedReview,
    rating: hydratedState.rating ?? renderedReview.rating ?? null,
    comment: hydratedState.comment ?? renderedReview.comment ?? null,
    listingId: hydratedState.listingId ?? renderedReview.listingId ?? null,
  };

  const resolvedRating =
    typeof activeReview.rating === 'number' && activeReview.rating > 0
      ? Math.min(5, Math.max(1, Math.round(activeReview.rating)))
      : null;

  const canViewPost = Boolean(
    onViewPost && (activeReview.matchedListing || activeReview.listingId)
  );
  const canViewReviewer = Boolean(activeReview.reviewerObj && onOpenReviewerProfile);
  const reviewerDisplayName = sanitizeDisplayName(
    activeReview.reviewerName,
    'Verified Buyer'
  );
  const showProductSection = Boolean(
    activeReview.itemTitle || activeReview.productImage || activeReview.listingId
  );

  const { highlightTags, noteText } = parseReviewComment(activeReview.comment);

  const ratingLabelText = resolvedRating
    ? RATING_LABELS[resolvedRating] || `${resolvedRating} out of 5 stars`
    : 'Store Review';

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
          <Text style={styles.headerTitle}>Review Details</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* 1. Product Header Row (if linked to a product) */}
          {showProductSection && (
            <>
              <View style={styles.productRow}>
                {activeReview.productImage ? (
                  <Image
                    source={{ uri: activeReview.productImage }}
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
                    {activeReview.itemTitle || 'Store Listing'}
                  </Text>
                  {Boolean(activeReview.priceLabel) && (
                    <Text style={styles.productPrice}>
                      {activeReview.priceLabel}
                    </Text>
                  )}
                  {canViewPost && onViewPost && (
                    <TouchableOpacity
                      style={styles.viewPostBtn}
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        onViewPost(activeReview);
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
            </>
          )}

          {/* 2. RATING & REVIEW */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>RATING &amp; REVIEW</Text>

            <View style={styles.ratingCard}>
              <View style={styles.ratingTopRow}>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((starIndex) => {
                    const filled = resolvedRating ? starIndex <= resolvedRating : false;
                    return (
                      <Ionicons
                        key={starIndex}
                        name={filled ? 'star' : 'star-outline'}
                        size={22}
                        color={filled ? '#F59E0B' : colors.textMuted}
                      />
                    );
                  })}
                </View>

                {resolvedRating && (
                  <View style={styles.scoreBadge}>
                    <Text style={styles.scoreBadgeText}>
                      {resolvedRating.toFixed(1)}
                    </Text>
                  </View>
                )}
              </View>

              <Text style={styles.ratingHeadline}>{ratingLabelText}</Text>
              <Text style={styles.ratingDate}>
                Received {activeReview.timeLabel}
              </Text>
            </View>

            {highlightTags.length > 0 && (
              <View style={styles.tagsWrap}>
                {highlightTags.map((tag) => (
                  <View key={tag} style={styles.tagPill}>
                    <Text style={styles.tagPillText}>{tag}</Text>
                  </View>
                ))}
              </View>
            )}

            {noteText ? (
              <View style={styles.commentBox}>
                <Text style={styles.commentText}>{noteText}</Text>
              </View>
            ) : isHydrating ? (
              <View style={styles.hydratingRow}>
                <ActivityIndicator size="small" color={colors.textMuted} />
                <Text style={[styles.emptyCommentText, { marginTop: 0 }]}>
                  Loading review details…
                </Text>
              </View>
            ) : highlightTags.length === 0 ? (
              <Text style={styles.emptyCommentText}>
                No written comment was left with this rating.
              </Text>
            ) : null}
          </View>

          <View style={styles.divider} />

          {/* 3. REVIEWER */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>REVIEWER</Text>

            <TouchableOpacity
              style={styles.reviewerRow}
              onPress={() => {
                if (canViewReviewer) {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onOpenReviewerProfile?.(activeReview.reviewerObj);
                }
              }}
              disabled={!canViewReviewer}
              activeOpacity={canViewReviewer ? 0.78 : 1}
            >
              {activeReview.reviewerAvatar ? (
                <Image
                  source={{ uri: activeReview.reviewerAvatar }}
                  style={styles.reviewerAvatar}
                  contentFit="cover"
                />
              ) : (
                <DefaultUserAvatar size={44} />
              )}

              <View style={styles.reviewerMeta}>
                <View style={styles.reviewerNameRow}>
                  <Text style={styles.reviewerName} numberOfLines={1}>
                    {reviewerDisplayName}
                  </Text>
                  {Boolean(activeReview.reviewerVerified) && (
                    <Image
                      source={require('../../assets/black-badge.png')}
                      style={styles.verifiedBadge}
                      contentFit="contain"
                      tintColor={colors.logoTint}
                    />
                  )}
                </View>

                <Text style={styles.reviewerSub} numberOfLines={1}>
                  {canViewReviewer
                    ? 'Tap to view profile'
                    : activeReview.reviewerLocation || 'Verified Buyer'}
                </Text>
              </View>

              {canViewReviewer && (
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
          {canViewPost && onViewPost ? (
            <TouchableOpacity
              style={styles.primaryFooterBtn}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onViewPost(activeReview);
              }}
              activeOpacity={0.86}
            >
              <Ionicons
                name="pricetag-outline"
                size={17}
                color={colors.primaryText}
              />
              <Text style={styles.primaryFooterText}>View Listing</Text>
            </TouchableOpacity>
          ) : canViewReviewer && onOpenReviewerProfile ? (
            <TouchableOpacity
              style={styles.primaryFooterBtn}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onOpenReviewerProfile(activeReview.reviewerObj);
              }}
              activeOpacity={0.86}
            >
              <Ionicons
                name="person-outline"
                size={17}
                color={colors.primaryText}
              />
              <Text style={styles.primaryFooterText}>View Reviewer Profile</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.primaryFooterBtn}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onClose();
              }}
              activeOpacity={0.86}
            >
              <Text style={styles.primaryFooterText}>Done</Text>
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>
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
    productPrice: {
      fontSize: 17,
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
    ratingCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 16,
    },
    ratingTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    starsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    scoreBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      backgroundColor: isDark
        ? 'rgba(245, 158, 11, 0.2)'
        : 'rgba(245, 158, 11, 0.14)',
    },
    scoreBadgeText: {
      fontSize: 13,
      fontWeight: '800',
      color: isDark ? '#FBBF24' : '#D97706',
    },
    ratingHeadline: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 10,
    },
    ratingDate: {
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textMuted,
      marginTop: 4,
    },
    tagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 12,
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
    commentBox: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      marginTop: 12,
    },
    commentText: {
      fontSize: 14.5,
      fontWeight: '500',
      color: colors.textPrimary,
      lineHeight: 21,
    },
    hydratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 12,
    },
    emptyCommentText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.textMuted,
      marginTop: 10,
    },
    reviewerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
    },
    reviewerAvatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    reviewerMeta: {
      flex: 1,
      marginLeft: 12,
      marginRight: 8,
    },
    reviewerNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    reviewerName: {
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
    reviewerSub: {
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
    primaryFooterBtn: {
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.16,
      shadowRadius: 6,
      elevation: 4,
    },
    primaryFooterText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
