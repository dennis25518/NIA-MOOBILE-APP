import React, { useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Modal,
  Platform,
  Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { DurationOption, DURATION_OPTIONS } from '../../../types/marketplace';
import { ComputedSellerAnalytics } from '../../../lib/commerce/analyticsService';
import { AnalyticsSkeleton } from '../../skeletons/AnalyticsSkeleton';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';
import { sanitizeListingTitle } from '../../../lib/core/textNormalize';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type ActivityMetric = 'views' | 'calls' | 'orders';

interface AnalyticsTabProps {
  stats: ComputedSellerAnalytics;
  statsDuration: DurationOption;
  setStatsDuration: (duration: DurationOption) => void;
  postsSortFilter: 'latest' | 'Views' | 'Calls' | 'Orders';
  setPostsSortFilter: (filter: 'latest' | 'Views' | 'Calls' | 'Orders') => void;
  sortedMyPosts: any[];
  resolvedReportsCount: number;
  resolvedRatingScore: string;
  resolvedReviewsCount?: number;
  loading?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onScroll?: (e: any) => void;
  onBack: () => void;
  onOpenListingDetail: (item: any) => void;
  onOpenFollowers?: () => void;
  onOpenOrders?: () => void;
}

const formatTzs = (amount: number | string | null | undefined): string | null => {
  const num =
    typeof amount === 'number'
      ? amount
      : parseInt(String(amount || '').replace(/[^\d]/g, ''), 10);
  if (!num || isNaN(num) || num <= 0) return null;
  return `TZS ${Math.round(num).toLocaleString('en-US')}`;
};

const ANALYTICS_INFO_ITEMS: Array<{ title: string; description: string }> = [
  {
    title: 'Views',
    description:
      'Times shoppers opened your listings during the selected period.',
  },
  {
    title: 'Calls',
    description:
      'Times buyers tapped Call on your listings during the selected period.',
  },
  {
    title: 'Orders & Value',
    description:
      'Direct orders submitted in the selected period and their combined value in TZS (excluding declined orders).',
  },
  {
    title: 'Buyer Interest',
    description:
      'Calls plus orders divided by views. Shows how effectively your photos and pricing turn viewers into buyers.',
  },
  {
    title: 'Activity (Last 7 Days)',
    description:
      'Rolling daily views, calls, and orders ending today. Tap any bar to inspect that day.',
  },
  {
    title: 'Followers',
    description:
      'Total people following your shop and new followers gained in this period. Tap to view your list.',
  },
  {
    title: 'Rating & Standing',
    description:
      'Your average customer rating from reviews and active policy reports on your shop.',
  },
];

export const AnalyticsTab: React.FC<AnalyticsTabProps> = ({
  stats,
  statsDuration,
  setStatsDuration,
  postsSortFilter,
  setPostsSortFilter,
  sortedMyPosts,
  resolvedReportsCount,
  resolvedRatingScore,
  resolvedReviewsCount = 0,
  loading = false,
  refreshing,
  onRefresh,
  onScroll,
  onBack,
  onOpenListingDetail,
  onOpenFollowers,
  onOpenOrders,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const durationPillRef = useRef<any>(null);
  const [showDurationDropdown, setShowDurationDropdown] = useState(false);
  const [showInfoSheet, setShowInfoSheet] = useState(false);
  const [durationDropdownPos, setDurationDropdownPos] = useState({ top: 120, right: 16 });
  const [activeMetric, setActiveMetric] = useState<ActivityMetric>('views');
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  // Activity series synced to the selected toggle (Views / Calls / Orders)
  const activeSeries = useMemo(() => {
    if (activeMetric === 'calls') return stats.dayCalls || [0, 0, 0, 0, 0, 0, 0];
    if (activeMetric === 'orders') return stats.dayOrders || [0, 0, 0, 0, 0, 0, 0];
    return stats.dayViews || [0, 0, 0, 0, 0, 0, 0];
  }, [activeMetric, stats.dayViews, stats.dayCalls, stats.dayOrders]);

  const maxActiveSeries = useMemo(() => Math.max(...activeSeries, 1), [activeSeries]);
  const peakActiveCount = useMemo(() => Math.max(...activeSeries, 0), [activeSeries]);
  const peakActiveIdx = useMemo(() => activeSeries.indexOf(peakActiveCount), [activeSeries, peakActiveCount]);
  const peakActiveLabel =
    peakActiveCount > 0 && stats.days[peakActiveIdx]
      ? `${stats.days[peakActiveIdx]} ${stats.dayDates?.[peakActiveIdx] || ''}`.trim()
      : '—';
  const avgActive = useMemo(() => {
    const sum = activeSeries.reduce((a, b) => a + b, 0);
    return (sum / 7).toFixed(1);
  }, [activeSeries]);
  const metricUnitLabel =
    activeMetric === 'calls' ? 'calls' : activeMetric === 'orders' ? 'orders' : 'views';

  // Period-synced sorting for All Posts so row metrics always match Summary
  const displayPosts = useMemo(() => {
    const list = [...sortedMyPosts];
    const getStat = (item: any) =>
      stats.perPostStats?.[String(item.id)] || {
        views: 0,
        calls: 0,
        orders: 0,
      };
    if (postsSortFilter === 'Views') {
      return list.sort((a, b) => getStat(b).views - getStat(a).views);
    }
    if (postsSortFilter === 'Calls') {
      return list.sort((a, b) => getStat(b).calls - getStat(a).calls);
    }
    if (postsSortFilter === 'Orders') {
      return list.sort((a, b) => getStat(b).orders - getStat(a).orders);
    }
    return list.sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [sortedMyPosts, postsSortFilter, stats.perPostStats]);

  const insightListing = useMemo(() => {
    if (!stats.insight?.listingId) return null;
    return sortedMyPosts.find((p) => String(p.id) === String(stats.insight?.listingId)) || null;
  }, [stats.insight?.listingId, sortedMyPosts]);

  if (loading && sortedMyPosts.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AnalyticsSkeleton />
      </View>
    );
  }

  const orderValueFormatted = formatTzs(stats.orderValueTzs);
  const statusSummaryParts: string[] = [];
  if (stats.pendingOrdersCount > 0) {
    statusSummaryParts.push(`${stats.pendingOrdersCount} pending`);
  }
  if (stats.completedOrdersCount > 0) {
    statusSummaryParts.push(`${stats.completedOrdersCount} confirmed`);
  }

  const renderTrendRow = (trend: 'up' | 'down' | 'flat', label: string) => (
    <View style={styles.growthRow}>
      <Ionicons
        name={
          trend === 'down'
            ? 'trending-down'
            : trend === 'up'
            ? 'trending-up'
            : 'remove-outline'
        }
        size={12}
        color={
          trend === 'down'
            ? '#DC2626'
            : trend === 'up'
            ? '#16A34A'
            : colors.textSecondary
        }
        style={{ marginRight: 3 }}
      />
      <Text
        style={[
          styles.growthText,
          trend === 'down' && { color: '#DC2626' },
          trend === 'flat' && { color: colors.textSecondary },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Top Header */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => {
            triggerHaptic();
            onBack();
          }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>Your Analytics</Text>

        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => {
            triggerHaptic();
            setShowInfoSheet(true);
          }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="information-circle-outline" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: 6, paddingBottom: 110 + insets.bottom },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textPrimary}
            colors={[colors.textPrimary]}
            progressBackgroundColor={colors.surfaceElevated}
          />
        }
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {/* 1. Summary Header + Duration Picker */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Summary</Text>
          <TouchableOpacity
            ref={durationPillRef}
            style={styles.durationPill}
            onPress={() => {
              triggerHaptic();
              if (durationPillRef.current?.measureInWindow) {
                durationPillRef.current.measureInWindow(
                  (x: number, y: number, width: number, height: number) => {
                    setDurationDropdownPos({
                      top: Math.round(y + height + 6),
                      right: Math.max(16, Math.round(SCREEN_WIDTH - (x + width))),
                    });
                    setShowDurationDropdown(true);
                  }
                );
              } else {
                setShowDurationDropdown(true);
              }
            }}
            activeOpacity={0.75}
          >
            <Text style={styles.durationPillText}>{statsDuration}</Text>
            <Ionicons
              name="chevron-down"
              size={13}
              color={colors.textPrimary}
              style={{ marginLeft: 4 }}
            />
          </TouchableOpacity>
        </View>

        {/* 2. Clean 2x2 Commerce KPI Grid */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiRow}>
            {/* Views */}
            <View style={styles.kpiCard}>
              <Text style={styles.cardLabel}>Views</Text>
              <Text style={styles.kpiValue}>
                {stats.totalViews.toLocaleString('en-US')}
              </Text>
              {renderTrendRow(stats.viewsGrowthTrend, stats.viewsGrowthLabel)}
            </View>

            {/* Calls */}
            <View style={styles.kpiCard}>
              <Text style={styles.cardLabel}>Calls</Text>
              <Text style={styles.kpiValue}>
                {stats.totalCalls.toLocaleString('en-US')}
              </Text>
              {renderTrendRow(stats.callsGrowthTrend, stats.callsGrowthLabel)}
            </View>
          </View>

          <View style={styles.kpiRow}>
            {/* Orders (tappable -> Notifications/Orders) */}
            <TouchableOpacity
              style={styles.kpiCard}
              onPress={() => {
                if (onOpenOrders) {
                  triggerHaptic();
                  onOpenOrders();
                }
              }}
              activeOpacity={onOpenOrders ? 0.78 : 1}
              disabled={!onOpenOrders}
            >
              <View style={styles.cardLabelRow}>
                <Text style={styles.cardLabel}>Orders</Text>
                {Boolean(onOpenOrders) && (
                  <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                )}
              </View>
              <Text style={styles.kpiValue}>
                {stats.totalOrders.toLocaleString('en-US')}
              </Text>
              <View style={styles.growthRow}>
                <Ionicons
                  name="bag-handle-outline"
                  size={11}
                  color={
                    stats.ordersGrowthTrend === 'up'
                      ? '#16A34A'
                      : stats.ordersGrowthTrend === 'down'
                      ? '#DC2626'
                      : colors.textSecondary
                  }
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.growthText,
                    stats.ordersGrowthTrend === 'down' && { color: '#DC2626' },
                    stats.ordersGrowthTrend === 'flat' && { color: colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {orderValueFormatted || stats.ordersDeltaLabel}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Buyer Interest / Conversion Rate */}
            <View style={styles.kpiCard}>
              <Text style={styles.cardLabel}>Interest</Text>
              <Text style={styles.kpiValue}>{stats.conversionRateLabel}</Text>
              <Text style={styles.kpiSubLabel} numberOfLines={1}>
                {stats.totalViews > 0 ? 'Calls & orders / view' : 'No views yet'}
              </Text>
            </View>
          </View>
        </View>

        {/* Optional Order Value Strip when orders exist */}
        {(orderValueFormatted || stats.pendingOrdersCount > 0) && (
          <TouchableOpacity
            style={styles.orderValueStrip}
            onPress={() => {
              if (onOpenOrders) {
                triggerHaptic();
                onOpenOrders();
              }
            }}
            activeOpacity={onOpenOrders ? 0.78 : 1}
            disabled={!onOpenOrders}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.orderValueStripLabel}>Order value ({statsDuration})</Text>
              <Text style={styles.orderValueStripAmount}>
                {orderValueFormatted || 'TZS 0'}
              </Text>
            </View>
            {statusSummaryParts.length > 0 && (
              <View style={styles.orderStatusBadge}>
                <Text style={styles.orderStatusBadgeText}>
                  {statusSummaryParts.join(' · ')}
                </Text>
              </View>
            )}
            {Boolean(onOpenOrders) && (
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.textMuted}
                style={{ marginLeft: 6 }}
              />
            )}
          </TouchableOpacity>
        )}

        {/* 3. Interactive Rolling 7-Day Activity Chart */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Activity</Text>
          <View style={styles.metricToggleRow}>
            {(['views', 'calls', 'orders'] as ActivityMetric[]).map((m) => {
              const active = activeMetric === m;
              const label = m === 'views' ? 'Views' : m === 'calls' ? 'Calls' : 'Orders';
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.metricTogglePill, active && styles.metricTogglePillActive]}
                  onPress={() => {
                    triggerHaptic();
                    setActiveMetric(m);
                  }}
                  activeOpacity={0.78}
                >
                  <Text
                    style={[
                      styles.metricToggleText,
                      active && styles.metricToggleTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.activityCard}>
          <View style={styles.barChartContainer}>
            {stats.days.map((dayName, idx) => {
              const count = activeSeries[idx] || 0;
              const dateNum = stats.dayDates?.[idx] || '';
              const isToday = idx === stats.todayIndex;
              const isSelected = idx === selectedDayIdx;
              const barHeightPct =
                count > 0 ? Math.min(100, Math.max(18, (count / maxActiveSeries) * 92)) : 10;

              return (
                <TouchableOpacity
                  key={`${dayName}-${dateNum}-${idx}`}
                  style={styles.barChartColumn}
                  onPress={() => {
                    triggerHaptic();
                    setSelectedDayIdx((prev) => (prev === idx ? null : idx));
                  }}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.barChartCount,
                      (isSelected || (isToday && selectedDayIdx === null)) && {
                        color: colors.textPrimary,
                      },
                    ]}
                  >
                    {count}
                  </Text>
                  <View
                    style={[
                      styles.barChartTrack,
                      isSelected && {
                        borderWidth: 1,
                        borderColor: colors.outlineStroke,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.barChartFill,
                        {
                          height: `${barHeightPct}%`,
                          backgroundColor:
                            count > 0
                              ? isSelected || selectedDayIdx === null
                                ? colors.textPrimary
                                : colors.textSecondary
                              : colors.border,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.barChartDay,
                      (isToday || isSelected) && styles.barChartDayActive,
                    ]}
                  >
                    {dayName}
                  </Text>
                  {dateNum ? (
                    <Text
                      style={[
                        styles.barChartDate,
                        (isToday || isSelected) && {
                          color: colors.textPrimary,
                          fontWeight: '700',
                        },
                      ]}
                    >
                      {dateNum}
                    </Text>
                  ) : null}
                  {isToday && <View style={styles.barChartActiveDot} />}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.activityFooterRow}>
            {selectedDayIdx !== null ? (
              <Text style={styles.activityFooterText} numberOfLines={1}>
                <Text style={styles.activityFooterBold}>
                  {stats.dayFullLabels?.[selectedDayIdx] ||
                    `${stats.days[selectedDayIdx]} ${stats.dayDates[selectedDayIdx]}`}
                </Text>
                {'  ·  '}
                {stats.dayViews[selectedDayIdx] || 0} views
                {' · '}
                {stats.dayCalls?.[selectedDayIdx] || 0} calls
                {' · '}
                {stats.dayOrders?.[selectedDayIdx] || 0} orders
              </Text>
            ) : (
              <>
                <Text style={styles.activityFooterText}>
                  Peak: <Text style={styles.activityFooterBold}>{peakActiveLabel}</Text> (
                  {peakActiveCount} {metricUnitLabel})
                </Text>
                <Text style={styles.activityFooterText}>
                  Avg: <Text style={styles.activityFooterBold}>{avgActive}/day</Text>
                </Text>
              </>
            )}
          </View>
        </View>

        {/* 4. Audience & Shop Standing */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Audience</Text>
        </View>

        <View style={styles.audienceRow}>
          {/* Followers (tappable -> Followers list) */}
          <TouchableOpacity
            style={styles.audienceCard}
            onPress={() => {
              if (onOpenFollowers) {
                triggerHaptic();
                onOpenFollowers();
              }
            }}
            activeOpacity={onOpenFollowers ? 0.78 : 1}
            disabled={!onOpenFollowers}
          >
            <View style={styles.cardLabelRow}>
              <Text style={styles.cardLabel}>Followers</Text>
              {Boolean(onOpenFollowers) && (
                <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
              )}
            </View>
            <Text style={styles.audienceValue}>
              {stats.followersCount.toLocaleString('en-US')}
            </Text>
            <View style={styles.growthRow}>
              <Ionicons
                name={stats.followersTrend === 'up' ? 'trending-up' : 'remove-outline'}
                size={12}
                color={stats.followersTrend === 'up' ? '#16A34A' : colors.textSecondary}
                style={{ marginRight: 3 }}
              />
              <Text
                style={[
                  styles.growthText,
                  stats.followersTrend !== 'up' && { color: colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {stats.followersDeltaLabel}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Rating */}
          <View style={styles.audienceCard}>
            <Text style={styles.cardLabel}>Rating</Text>
            <Text style={styles.audienceValue}>{resolvedRatingScore} ★</Text>
            <View style={styles.growthRow}>
              <Ionicons
                name="star"
                size={11}
                color={resolvedRatingScore !== '0.0' ? '#EAB308' : colors.textMuted}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.kpiSubLabel} numberOfLines={1}>
                {resolvedReviewsCount > 0
                  ? `${resolvedReviewsCount} ${resolvedReviewsCount === 1 ? 'review' : 'reviews'}`
                  : 'No reviews yet'}
              </Text>
            </View>
          </View>
        </View>

        {/* Compact Shop Standing Strip (replaces oversized Reports card) */}
        <View
          style={[
            styles.standingStrip,
            resolvedReportsCount > 0 && {
              borderColor: 'rgba(239, 68, 68, 0.35)',
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
            },
          ]}
        >
          <Ionicons
            name={resolvedReportsCount === 0 ? 'checkmark-circle' : 'alert-circle'}
            size={16}
            color={resolvedReportsCount === 0 ? '#16A34A' : '#EF4444'}
            style={{ marginRight: 8 }}
          />
          <Text
            style={[
              styles.standingStripText,
              resolvedReportsCount > 0 && { color: '#EF4444' },
            ]}
          >
            {resolvedReportsCount === 0
              ? 'Shop standing: Good · 0 reports'
              : `${resolvedReportsCount} active ${resolvedReportsCount === 1 ? 'report' : 'reports'} on your shop`}
          </Text>
        </View>

        {/* 5. Actionable Smart Insight Card */}
        {stats.insight && (
          <TouchableOpacity
            style={styles.insightCard}
            onPress={() => {
              if (insightListing) {
                triggerHaptic();
                onOpenListingDetail(insightListing);
              }
            }}
            activeOpacity={insightListing ? 0.8 : 1}
            disabled={!insightListing}
          >
            <View style={styles.insightIconBox}>
              <Ionicons
                name={(stats.insight.icon as keyof typeof Ionicons.glyphMap) || 'bulb-outline'}
                size={18}
                color={colors.textPrimary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.insightTitle}>{stats.insight.title}</Text>
              <Text style={styles.insightBody}>{stats.insight.body}</Text>
            </View>
            {Boolean(insightListing) && (
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            )}
          </TouchableOpacity>
        )}

        {/* 6. Enriched Period-Synced All Posts */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>All posts</Text>
          <Text style={styles.periodHintText}>In {statsDuration}</Text>
        </View>

        <View style={styles.postsFilterRow}>
          {(['latest', 'Views', 'Calls', 'Orders'] as const).map((filterKey) => {
            const isActive = postsSortFilter === filterKey;
            const displayLabel = filterKey === 'latest' ? 'Latest' : filterKey;
            return (
              <TouchableOpacity
                key={filterKey}
                style={[styles.postsFilterPill, isActive && styles.postsFilterPillActive]}
                onPress={() => {
                  triggerHaptic();
                  setPostsSortFilter(filterKey);
                }}
                activeOpacity={0.75}
              >
                <Text
                  style={[styles.postsFilterText, isActive && styles.postsFilterTextActive]}
                >
                  {displayLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.topPostsCard}>
          {displayPosts.length === 0 ? (
            <Text style={styles.topPostsEmpty}>No posts published by your store yet.</Text>
          ) : (
            displayPosts.map((item, index) => {
              const photoUrl =
                item.thumbnail_url ||
                (Array.isArray(item.images) && item.images.length > 0
                  ? item.images[0]
                  : 'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp');
              const isVideo = item.media_type === 'video' || Boolean(item.video_url);
              const isSold = item.status === 'sold';
              const priceLabel = formatTzs(item.price_tzs ?? item.price);
              const postStat = stats.perPostStats?.[String(item.id)] || {
                views: 0,
                calls: 0,
                orders: 0,
              };
              const postRate =
                postStat.views > 0 && postStat.calls + postStat.orders > 0
                  ? Math.min(
                      100,
                      Math.round(((postStat.calls + postStat.orders) / postStat.views) * 100)
                    )
                  : null;

              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.topPostItemRow,
                    index === displayPosts.length - 1 && { borderBottomWidth: 0 },
                  ]}
                  onPress={() => onOpenListingDetail(item)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.topPostRankNumber}>{index + 1}</Text>
                  <View style={styles.topPostThumbWrap}>
                    <Image
                      source={{ uri: photoUrl }}
                      style={styles.topPostThumbnail}
                      contentFit="cover"
                    />
                    {isVideo && (
                      <View style={styles.videoMiniBadge}>
                        <Ionicons name="play" size={9} color="#FFFFFF" />
                      </View>
                    )}
                  </View>
                  <View style={styles.topPostDetails}>
                    <View style={styles.topPostTitleLine}>
                      <Text style={styles.topPostItemTitle} numberOfLines={1}>
                        {sanitizeListingTitle(item.title, 'Product Item')}
                      </Text>
                      {isSold && (
                        <View style={styles.soldBadge}>
                          <Text style={styles.soldBadgeText}>SOLD</Text>
                        </View>
                      )}
                    </View>
                    {priceLabel ? (
                      <Text style={styles.topPostPrice} numberOfLines={1}>
                        {priceLabel}
                      </Text>
                    ) : null}
                    <View style={styles.topPostStatsRow}>
                      <View style={styles.topPostStatItem}>
                        <Ionicons
                          name="eye-outline"
                          size={13}
                          color={colors.textMuted}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.topPostStatValue}>{postStat.views}</Text>
                      </View>

                      <View style={styles.topPostStatDivider} />

                      <View style={styles.topPostStatItem}>
                        <Ionicons
                          name="call-outline"
                          size={13}
                          color={colors.textMuted}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.topPostStatValue}>{postStat.calls}</Text>
                      </View>

                      <View style={styles.topPostStatDivider} />

                      <View style={styles.topPostStatItem}>
                        <Ionicons
                          name="bag-handle-outline"
                          size={13}
                          color={colors.textMuted}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.topPostStatValue}>{postStat.orders}</Text>
                      </View>

                      {postRate !== null && (
                        <View style={styles.postRateBadge}>
                          <Text style={styles.postRateBadgeText}>{postRate}%</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Duration Dropdown Popover */}
      <Modal
        visible={showDurationDropdown}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDurationDropdown(false)}
      >
        <TouchableOpacity
          style={styles.durationDropdownBackdrop}
          activeOpacity={1}
          onPress={() => setShowDurationDropdown(false)}
        >
          <View
            style={[
              styles.durationDropdownSheet,
              {
                top: durationDropdownPos.top,
                right: durationDropdownPos.right,
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <Text style={styles.durationDropdownTitle}>Time period</Text>

            {DURATION_OPTIONS.map((opt) => {
              const isSelected = statsDuration === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[
                    styles.durationDropdownOptionItem,
                    isSelected && styles.durationDropdownOptionItemActive,
                  ]}
                  onPress={() => {
                    triggerHaptic();
                    setStatsDuration(opt);
                    setShowDurationDropdown(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.durationDropdownOptionText,
                      isSelected && styles.durationDropdownOptionTextActive,
                    ]}
                  >
                    {opt}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark" size={17} color={colors.textPrimary} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Analytics Info Sheet */}
      <Modal
        visible={showInfoSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowInfoSheet(false)}
      >
        <View style={styles.infoBackdrop}>
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setShowInfoSheet(false)}
          />
          <View
            style={[
              styles.infoSheet,
              { paddingBottom: Math.max(insets.bottom, 20) },
            ]}
          >
            <View style={styles.infoHandleWrap}>
              <View style={styles.infoHandle} />
            </View>

            <View style={styles.infoHeader}>
              <Text style={styles.infoHeaderTitle}>About Your Analytics</Text>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setShowInfoSheet(false);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 }}
            >
              {ANALYTICS_INFO_ITEMS.map((item) => (
                <View key={item.title} style={{ marginBottom: 18 }}>
                  <Text style={styles.infoItemTitle}>{item.title}</Text>
                  <Text style={styles.infoItemDesc}>{item.description}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    scrollContent: {
      paddingHorizontal: 16,
      paddingTop: 8,
    },
    headerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: Platform.OS === 'ios' ? 6 : 8,
      paddingBottom: 10,
      backgroundColor: colors.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
      zIndex: 999,
      elevation: 4,
    },
    headerIconBtn: {
      paddingVertical: 6,
      paddingHorizontal: 4,
    },
    headerTitle: {
      fontSize: 17.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 16,
      marginBottom: 10,
    },
    sectionTitle: {
      fontSize: 19,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    periodHintText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    durationPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 20,
    },
    durationPillText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    kpiGrid: {
      gap: 10,
    },
    kpiRow: {
      flexDirection: 'row',
      gap: 10,
    },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.cardBg,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      minHeight: 106,
      justifyContent: 'space-between',
    },
    cardLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    cardLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    kpiValue: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.5,
      marginVertical: 2,
    },
    kpiSubLabel: {
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    growthRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 2,
    },
    growthText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#16A34A',
      flexShrink: 1,
    },
    orderValueStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 10,
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    orderValueStripLabel: {
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    orderValueStripAmount: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 1,
    },
    orderStatusBadge: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 10,
    },
    orderStatusBadgeText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    metricToggleRow: {
      flexDirection: 'row',
      gap: 6,
    },
    metricTogglePill: {
      paddingVertical: 5,
      paddingHorizontal: 11,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    metricTogglePillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    metricToggleText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    metricToggleTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    activityCard: {
      backgroundColor: colors.cardBg,
      borderRadius: 20,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    barChartContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
      height: 148,
      paddingTop: 6,
    },
    barChartColumn: {
      alignItems: 'center',
      flex: 1,
    },
    barChartCount: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 6,
    },
    barChartTrack: {
      width: 24,
      height: 88,
      backgroundColor: colors.surface,
      borderRadius: 12,
      justifyContent: 'flex-end',
      overflow: 'hidden',
      alignItems: 'center',
    },
    barChartFill: {
      width: '100%',
      borderRadius: 12,
    },
    barChartDay: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 7,
      fontWeight: '600',
    },
    barChartDayActive: {
      color: colors.textPrimary,
      fontWeight: '800',
    },
    barChartDate: {
      fontSize: 10,
      fontWeight: '500',
      color: colors.textMuted,
      marginTop: 1,
    },
    barChartActiveDot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.primaryBg,
      marginTop: 3,
    },
    activityFooterRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 14,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    activityFooterText: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    activityFooterBold: {
      fontWeight: '800',
      color: colors.textPrimary,
    },
    audienceRow: {
      flexDirection: 'row',
      gap: 10,
    },
    audienceCard: {
      flex: 1,
      backgroundColor: colors.cardBg,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      justifyContent: 'space-between',
      minHeight: 100,
    },
    audienceValue: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.textPrimary,
      marginVertical: 2,
      letterSpacing: -0.3,
    },
    standingStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 10,
      backgroundColor: colors.cardBg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    standingStripText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    insightCard: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 14,
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 12,
    },
    insightIconBox: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    insightTitle: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    insightBody: {
      fontSize: 12.5,
      lineHeight: 17.5,
      color: colors.textSecondary,
    },
    postsFilterRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 12,
    },
    postsFilterPill: {
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    postsFilterPillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    postsFilterText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    postsFilterTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    topPostsCard: {
      backgroundColor: colors.cardBg,
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 16,
    },
    topPostsEmpty: {
      fontSize: 13,
      color: colors.textMuted,
      fontStyle: 'italic',
      paddingVertical: 14,
    },
    topPostItemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    topPostRankNumber: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textMuted,
      width: 22,
    },
    topPostThumbWrap: {
      position: 'relative',
      marginRight: 12,
    },
    topPostThumbnail: {
      width: 46,
      height: 46,
      borderRadius: 10,
      backgroundColor: colors.iconBg,
    },
    videoMiniBadge: {
      position: 'absolute',
      right: 3,
      bottom: 3,
      width: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: 'rgba(0,0,0,0.68)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    topPostDetails: {
      flex: 1,
    },
    topPostTitleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    topPostItemTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    soldBadge: {
      backgroundColor: '#DC2626',
      paddingHorizontal: 5,
      paddingVertical: 1.5,
      borderRadius: 4,
    },
    soldBadgeText: {
      fontSize: 9,
      fontWeight: '800',
      color: '#FFFFFF',
      letterSpacing: 0.4,
    },
    topPostPrice: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: 1,
    },
    topPostStatsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 4,
    },
    topPostStatItem: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    topPostStatValue: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    topPostStatDivider: {
      width: 3,
      height: 3,
      borderRadius: 1.5,
      backgroundColor: colors.border,
      marginHorizontal: 8,
    },
    postRateBadge: {
      marginLeft: 'auto',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 8,
    },
    postRateBadgeText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    durationDropdownBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.25)',
    },
    durationDropdownSheet: {
      position: 'absolute',
      width: 180,
      backgroundColor: colors.surfaceElevated,
      borderRadius: 16,
      paddingVertical: 8,
      paddingHorizontal: 4,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.18,
      shadowRadius: 14,
      elevation: 10,
    },
    durationDropdownTitle: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
      paddingHorizontal: 12,
      paddingTop: 6,
      paddingBottom: 6,
    },
    durationDropdownOptionItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 10,
    },
    durationDropdownOptionItemActive: {
      backgroundColor: colors.surface,
    },
    durationDropdownOptionText: {
      fontSize: 14.5,
      fontWeight: '500',
      color: colors.textPrimary,
    },
    durationDropdownOptionTextActive: {
      fontWeight: '700',
      color: colors.textPrimary,
    },
    infoBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'flex-end',
    },
    infoSheet: {
      backgroundColor: colors.cardBg,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      maxHeight: '82%',
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    infoHandleWrap: {
      alignItems: 'center',
      marginBottom: 10,
    },
    infoHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
    },
    infoHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingBottom: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    infoHeaderTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    infoItemTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 4,
    },
    infoItemDesc: {
      fontSize: 13.5,
      lineHeight: 20,
      color: colors.textSecondary,
    },
  });
