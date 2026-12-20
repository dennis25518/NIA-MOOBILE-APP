import React, { useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Modal,
  Alert,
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

interface AnalyticsTabProps {
  stats: ComputedSellerAnalytics;
  statsDuration: DurationOption;
  setStatsDuration: (duration: DurationOption) => void;
  postsSortFilter: 'latest' | 'Views' | 'Calls' | 'Orders';
  setPostsSortFilter: (filter: 'latest' | 'Views' | 'Calls' | 'Orders') => void;
  sortedMyPosts: any[];
  resolvedReportsCount: number;
  resolvedRatingScore: string;
  loading?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onScroll?: (e: any) => void;
  onBack: () => void;
  onOpenListingDetail: (item: any) => void;
}

const getDurationIntervalDates = (duration: string) => {
  const daysCount =
    duration.includes('90') ? 90 :
    duration.includes('60') ? 60 :
    duration.includes('30') ? 30 :
    duration.includes('14') ? 14 : 7;
  const now = new Date();
  const startDate = new Date(now.getTime() - daysCount * 24 * 60 * 60 * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const startStr = `${startDate.getDate()} ${months[startDate.getMonth()]}`;
  const endStr = `${now.getDate()} ${months[now.getMonth()]}`;
  return { startStr, endStr };
};

const ANALYTICS_INFO_ITEMS: Array<{ title: string; description: string }> = [
  {
    title: 'Views',
    description:
      'The number of times shoppers opened your listings during the selected time period.',
  },
  {
    title: 'Calls',
    description:
      'The number of times buyers tapped Call on your listings during the selected time period.',
  },
  {
    title: 'Orders',
    description:
      'Direct orders and buyer inquiries submitted on your listings during the selected time period.',
  },
  {
    title: 'Followers',
    description:
      'Total accounts following your shop, including new followers gained during the selected time period.',
  },
  {
    title: 'Activity (Mon–Sun)',
    description:
      'Daily listing views for the current calendar week. The chart resets automatically every Monday.',
  },
  {
    title: 'Reports',
    description:
      'Active buyer flags or policy reports on your account. Zero means your shop is in good standing.',
  },
  {
    title: 'Reviews',
    description:
      'Your average rating calculated from verified customer reviews. Starts at 0.0 until your first review.',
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
  loading = false,
  refreshing,
  onRefresh,
  onScroll,
  onBack,
  onOpenListingDetail,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const durationPillRef = useRef<any>(null);
  const [showDurationDropdown, setShowDurationDropdown] = useState(false);
  const [showInfoSheet, setShowInfoSheet] = useState(false);
  const [durationDropdownPos, setDurationDropdownPos] = useState({ top: 120, right: 16 });
  const [analyticsChartWidth, setAnalyticsChartWidth] = useState(150);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(style);
  };

  const intervalDates = getDurationIntervalDates(statsDuration);

  if (loading && sortedMyPosts.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AnalyticsSkeleton />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* 1. Top Header Row: Back on Left, "Your Analytics" at Center, Circular (i) on Right */}
      <View style={styles.analyticsHeaderBar}>
        <TouchableOpacity
          style={styles.analyticsHeaderBackBtn}
          onPress={() => {
            triggerHaptic();
            onBack();
          }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.analyticsHeaderTitle}>Your Analytics</Text>

        <TouchableOpacity
          style={styles.analyticsHeaderInfoBtn}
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
        contentContainerStyle={[styles.scrollContent, { paddingTop: 6, paddingBottom: 110 + insets.bottom }]}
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
        {/* 2. Summary Header Row with Duration Dropdown Pill */}
        <View style={styles.analyticsSummaryHeaderRow}>
          <Text style={styles.analyticsSummaryTitle}>Summary</Text>

          <TouchableOpacity
            ref={durationPillRef}
            style={styles.analyticsDurationPill}
            onPress={() => {
              triggerHaptic();
              if (durationPillRef.current?.measureInWindow) {
                durationPillRef.current.measureInWindow((x: number, y: number, width: number, height: number) => {
                  setDurationDropdownPos({
                    top: Math.round(y + height + 6),
                    right: Math.max(16, Math.round(SCREEN_WIDTH - (x + width))),
                  });
                  setShowDurationDropdown(true);
                });
              } else {
                setShowDurationDropdown(true);
              }
            }}
            activeOpacity={0.75}
          >
            <Text style={styles.analyticsDurationPillText}>{statsDuration}</Text>
            <Ionicons name="chevron-down" size={13} color={colors.textPrimary} style={{ marginLeft: 4 }} />
          </TouchableOpacity>
        </View>

        {/* 3. Three Sections: Extended full width */}
        <View style={styles.analyticsThreeSectionsRow}>
          {/* Bigger Section: Views with Smooth Line Chart */}
          <View style={styles.analyticsBigCard}>
            <View>
              <Text style={styles.analyticsCardLabel}>Views</Text>
              <Text style={styles.analyticsBigNumber}>{stats.totalViews.toLocaleString('en-US')}</Text>
              <View style={styles.analyticsGrowthBadge}>
                <Ionicons
                  name={
                    stats.viewsGrowthTrend === 'down'
                      ? 'trending-down'
                      : stats.viewsGrowthTrend === 'up'
                      ? 'trending-up'
                      : 'remove-outline'
                  }
                  size={12}
                  color={
                    stats.viewsGrowthTrend === 'down'
                      ? '#DC2626'
                      : stats.viewsGrowthTrend === 'up'
                      ? '#16A34A'
                      : colors.textSecondary
                  }
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.analyticsGrowthText,
                    stats.viewsGrowthTrend === 'down' && { color: '#DC2626' },
                    stats.viewsGrowthTrend === 'flat' && { color: colors.textSecondary },
                  ]}
                >
                  {stats.viewsGrowthLabel}
                </Text>
              </View>
            </View>

            {/* Real Time-Series Sparkline */}
            <View style={styles.analyticsLineChartContainer}>
              <View
                style={styles.analyticsLineChartBox}
                onLayout={(e) => {
                  const w = e.nativeEvent.layout.width;
                  if (w > 20 && Math.abs(w - analyticsChartWidth) > 2) {
                    setAnalyticsChartWidth(w);
                  }
                }}
              >
                {(() => {
                  const linePoints =
                    stats.sparklinePoints && stats.sparklinePoints.length >= 2
                      ? stats.sparklinePoints
                      : [0, 0, 0, 0, 0, 0, 0];
                  const chartH = 46;
                  const chartW = analyticsChartWidth || 150;
                  const hasAnyActivity = linePoints.some((v) => v > 0);

                  return linePoints.map((pt, idx) => {
                    if (idx === linePoints.length - 1) return null;
                    const nextPt = linePoints[idx + 1];
                    const x1 = (idx / (linePoints.length - 1)) * chartW;
                    const y1 = chartH - pt * (chartH - 8) - 4;
                    const x2 = ((idx + 1) / (linePoints.length - 1)) * chartW;
                    const y2 = chartH - nextPt * (chartH - 8) - 4;
                    const dx = x2 - x1;
                    const dy = y2 - y1;
                    const length = Math.sqrt(dx * dx + dy * dy);
                    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
                    const midX = (x1 + x2) / 2;
                    const midY = (y1 + y2) / 2;

                    return (
                      <View
                        key={idx}
                        style={{
                          position: 'absolute',
                          left: midX - length / 2,
                          top: midY - 1.25,
                          width: length,
                          height: 2.5,
                          backgroundColor: hasAnyActivity ? colors.textPrimary : colors.border,
                          borderRadius: 1.25,
                          transform: [{ rotate: `${angle}deg` }],
                        }}
                      />
                    );
                  });
                })()}
              </View>

              {/* Start & End Interval Dates */}
              <View style={styles.analyticsSparklineDatesRow}>
                <Text style={styles.analyticsSparklineDateText}>{intervalDates.startStr}</Text>
                <Text style={styles.analyticsSparklineDateText}>{intervalDates.endStr}</Text>
              </View>
            </View>
          </View>

          {/* Right Column: Two stacked cards (Calls on top, Orders below) */}
          <View style={styles.analyticsRightCol}>
            {/* Top: Calls */}
            <View style={styles.analyticsSmallCard}>
              <Text style={styles.analyticsCardLabel}>Calls</Text>
              <Text style={styles.analyticsSmallNumber}>{stats.totalCalls.toLocaleString('en-US')}</Text>
              <View style={styles.analyticsGrowthBadge}>
                <Ionicons
                  name={
                    stats.callsGrowthTrend === 'down'
                      ? 'trending-down'
                      : stats.callsGrowthTrend === 'up'
                      ? 'trending-up'
                      : 'remove-outline'
                  }
                  size={11}
                  color={
                    stats.callsGrowthTrend === 'down'
                      ? '#DC2626'
                      : stats.callsGrowthTrend === 'up'
                      ? '#16A34A'
                      : colors.textSecondary
                  }
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.analyticsGrowthText,
                    stats.callsGrowthTrend === 'down' && { color: '#DC2626' },
                    stats.callsGrowthTrend === 'flat' && { color: colors.textSecondary },
                  ]}
                >
                  {stats.callsGrowthLabel}
                </Text>
              </View>
            </View>

            {/* Below: Orders */}
            <View style={styles.analyticsSmallCard}>
              <Text style={styles.analyticsCardLabel}>Orders</Text>
              <Text style={styles.analyticsSmallNumber}>{stats.totalOrders.toLocaleString('en-US')}</Text>
              <View style={styles.analyticsGrowthBadge}>
                <Ionicons
                  name="bag-handle"
                  size={11}
                  color={
                    stats.ordersGrowthTrend === 'down'
                      ? '#DC2626'
                      : stats.ordersGrowthTrend === 'up'
                      ? '#16A34A'
                      : colors.textSecondary
                  }
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.analyticsGrowthText,
                    stats.ordersGrowthTrend === 'down' && { color: '#DC2626' },
                    stats.ordersGrowthTrend === 'flat' && { color: colors.textSecondary },
                  ]}
                >
                  {stats.ordersDeltaLabel}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 3b. Audience Section: Live Followers Growth */}
        <View style={styles.analyticsSectionHeaderRow}>
          <Text style={styles.analyticsSectionHeaderTitle}>Audience</Text>
        </View>

        <View
          style={{
            marginHorizontal: 16,
            marginBottom: 4,
            backgroundColor: colors.cardBg,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 16,
            paddingVertical: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: colors.surfaceElevated,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="people-outline" size={20} color={colors.textPrimary} />
            </View>
            <View>
              <Text style={styles.analyticsCardLabel}>Followers</Text>
              <Text style={{ fontSize: 22, fontWeight: '800', color: colors.textPrimary, marginTop: 1 }}>
                {stats.followersCount.toLocaleString('en-US')}
              </Text>
            </View>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor:
                stats.followersTrend === 'up'
                  ? 'rgba(22, 163, 74, 0.12)'
                  : colors.surfaceElevated,
            }}
          >
            <Ionicons
              name={stats.followersTrend === 'up' ? 'trending-up' : 'remove-outline'}
              size={12}
              color={stats.followersTrend === 'up' ? '#16A34A' : colors.textSecondary}
              style={{ marginRight: 4 }}
            />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: stats.followersTrend === 'up' ? '#16A34A' : colors.textSecondary,
              }}
            >
              {stats.followersDeltaLabel}
            </Text>
          </View>
        </View>

        {/* 4. Health Section: Reports and Reviews */}
        <View style={styles.analyticsSectionHeaderRow}>
          <Text style={styles.analyticsSectionHeaderTitle}>Health</Text>
        </View>

        <View style={styles.analyticsHealthRow}>
          {/* Card 1: Reports */}
          <View style={styles.analyticsHealthCard}>
            <Text style={styles.analyticsCardLabel}>Reports</Text>
            <Text style={styles.analyticsHealthNumber}>{resolvedReportsCount}</Text>
            <View style={styles.analyticsHealthStatusRow}>
              <Ionicons
                name={resolvedReportsCount === 0 ? 'checkmark-circle' : 'alert-circle'}
                size={12}
                color={resolvedReportsCount === 0 ? '#16A34A' : '#EF4444'}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.analyticsHealthStatusText}>
                {resolvedReportsCount === 0 ? 'No violations' : `${resolvedReportsCount} active flags`}
              </Text>
            </View>
          </View>

          {/* Card 2: Reviews / Ratings */}
          <View style={styles.analyticsHealthCard}>
            <Text style={styles.analyticsCardLabel}>Reviews</Text>
            <Text style={styles.analyticsHealthNumber}>{resolvedRatingScore} ★</Text>
            <View style={styles.analyticsHealthStatusRow}>
              <Ionicons
                name="star"
                size={12}
                color={resolvedRatingScore !== '0.0' ? '#EAB308' : '#94A3B8'}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.analyticsHealthStatusText}>
                {resolvedRatingScore !== '0.0' ? 'Based on customer reviews' : 'No reviews yet'}
              </Text>
            </View>
          </View>
        </View>

        {/* 5. Activity Section: Bar Chart Card */}
        <View style={styles.analyticsSectionHeaderRow}>
          <Text style={styles.analyticsSectionHeaderTitle}>Activity</Text>
        </View>

        <View style={styles.activityCard}>
          <View style={styles.barChartContainer}>
            {stats.days.map((dayName, idx) => {
              const count = stats.dayViews[idx] || 0;
              const dateNum = stats.dayDates?.[idx] || '';
              const isToday = idx === stats.todayIndex;
              const barHeightPct = Math.min(100, Math.max(16, (count / stats.maxDayViews) * 85));

              return (
                <View key={`${dayName}-${dateNum}-${idx}`} style={styles.barChartColumn}>
                  <Text style={styles.barChartCount}>{count}</Text>
                  <View style={styles.barChartTrack}>
                    <View
                      style={[
                        styles.barChartFill,
                        {
                          height: `${barHeightPct}%`,
                          backgroundColor: count > 0 ? colors.textPrimary : colors.border,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.barChartDay,
                      isToday && styles.barChartDayActive,
                    ]}
                  >
                    {dayName}
                  </Text>
                  {dateNum ? (
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: isToday ? '700' : '500',
                        color: isToday ? colors.textPrimary : colors.textMuted,
                        marginTop: 1,
                      }}
                    >
                      {dateNum}
                    </Text>
                  ) : null}
                  {isToday && <View style={styles.barChartActiveDot} />}
                </View>
              );
            })}
          </View>

          <View style={styles.activityFooterRow}>
            <Text style={styles.activityFooterText}>
              Peak: <Text style={styles.activityFooterBold}>{stats.peakDay}</Text> ({stats.peakCount} views)
            </Text>
            <Text style={styles.activityFooterText}>
              Avg: <Text style={styles.activityFooterBold}>{stats.avgViews}/day</Text>
            </Text>
          </View>
        </View>

        {/* 6. All Posts Section */}
        <View style={styles.analyticsSectionHeaderRow}>
          <Text style={styles.analyticsSectionHeaderTitle}>All posts</Text>
        </View>

        {/* Sort Filters */}
        <View style={styles.postsFilterRow}>
          {(['latest', 'Views', 'Calls', 'Orders'] as const).map((filterKey) => {
            const isActive = postsSortFilter === filterKey;
            return (
              <TouchableOpacity
                key={filterKey}
                style={[
                  styles.postsFilterPill,
                  isActive && styles.postsFilterPillActive,
                ]}
                onPress={() => {
                  triggerHaptic();
                  setPostsSortFilter(filterKey);
                }}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.postsFilterText,
                    isActive && styles.postsFilterTextActive,
                  ]}
                >
                  {filterKey}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Posts List Card */}
        <View style={styles.topPostsCard}>
          {sortedMyPosts.length === 0 ? (
            <Text style={styles.topPostsEmpty}>No posts published by your store yet.</Text>
          ) : (
            sortedMyPosts.map((item, index) => {
              const photoUrl =
                item.images && item.images.length > 0
                  ? item.images[0]
                  : 'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp';

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.topPostItemRow}
                  onPress={() => onOpenListingDetail(item)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.topPostRankNumber}>{index + 1}</Text>
                  <Image source={{ uri: photoUrl }} style={styles.topPostThumbnail} />
                  <View style={styles.topPostDetails}>
                    <Text style={styles.topPostItemTitle} numberOfLines={1}>
                      {sanitizeListingTitle(item.title, 'Product Item')}
                    </Text>
                    {/* Icons below product name */}
                    <View style={styles.topPostStatsRow}>
                      <View style={styles.topPostStatItem}>
                        <Ionicons name="eye-outline" size={13} color="#64748B" style={{ marginRight: 4 }} />
                        <Text style={styles.topPostStatValue}>{item.views_count || 0}</Text>
                      </View>

                      <View style={styles.topPostStatDivider} />

                      <View style={styles.topPostStatItem}>
                        <Ionicons name="call-outline" size={13} color="#64748B" style={{ marginRight: 4 }} />
                        <Text style={styles.topPostStatValue}>{item.calls_count || 0}</Text>
                      </View>

                      <View style={styles.topPostStatDivider} />

                      <View style={styles.topPostStatItem}>
                        <Ionicons name="bag-handle-outline" size={13} color="#64748B" style={{ marginRight: 4 }} />
                        <Text style={styles.topPostStatValue}>{item.orders_count || item.texts_count || 0}</Text>
                      </View>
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

      {/* Instagram-Style Slide-Up Analytics Info Sheet */}
      <Modal
        visible={showInfoSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowInfoSheet(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.55)',
            justifyContent: 'flex-end',
          }}
        >
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setShowInfoSheet(false)}
          />
          <View
            style={{
              backgroundColor: colors.cardBg,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              maxHeight: '82%',
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 20),
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
            }}
          >
            {/* Top Drag Handle */}
            <View style={{ alignItems: 'center', marginBottom: 10 }}>
              <View
                style={{
                  width: 38,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: colors.border,
                }}
              />
            </View>

            {/* Sheet Header */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 20,
                paddingBottom: 14,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.border,
              }}
            >
              <Text
                style={{
                  fontSize: 17,
                  fontWeight: '800',
                  color: colors.textPrimary,
                }}
              >
                About Your Analytics
              </Text>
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

            {/* Metric Definitions List */}
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 }}
            >
              {ANALYTICS_INFO_ITEMS.map((item) => (
                <View key={item.title} style={{ marginBottom: 20 }}>
                  <Text
                    style={{
                      fontSize: 15,
                      fontWeight: '700',
                      color: colors.textPrimary,
                      marginBottom: 4,
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13.5,
                      lineHeight: 20,
                      color: colors.textSecondary,
                    }}
                  >
                    {item.description}
                  </Text>
                </View>
              ))}

              <View
                style={{
                  paddingTop: 12,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.textMuted,
                    lineHeight: 18,
                  }}
                >
                  — shows when data is not yet available. Metrics update live as shoppers interact with your listings.
                </Text>
              </View>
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
  analyticsHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 6 : 8,
    paddingBottom: 10,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    zIndex: 999,
    elevation: 4,
  },
  analyticsHeaderBackBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  analyticsHeaderTitle: {
    fontSize: 17.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  analyticsHeaderInfoBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  analyticsSummaryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 0,
    marginTop: 12,
    marginBottom: 12,
  },
  analyticsSummaryTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  analyticsDurationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
  },
  analyticsDurationPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  analyticsThreeSectionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 0,
    marginBottom: 16,
  },
  analyticsBigCard: {
    flex: 1.15,
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    justifyContent: 'space-between',
    minHeight: 215,
  },
  analyticsCardLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 4,
  },
  analyticsBigNumber: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  analyticsGrowthBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  analyticsGrowthText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#16A34A',
  },
  analyticsLineChartContainer: {
    marginTop: 16,
  },
  analyticsLineChartBox: {
    width: '100%',
    height: 48,
    position: 'relative',
    overflow: 'hidden',
  },
  analyticsSparklineDatesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  analyticsSparklineDateText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  analyticsRightCol: {
    flex: 1,
    flexDirection: 'column',
    gap: 10,
  },
  analyticsSmallCard: {
    flex: 1,
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    justifyContent: 'center',
  },
  analyticsSmallNumber: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    marginVertical: 2,
    letterSpacing: -0.3,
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
  analyticsSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 10,
  },
  analyticsSectionHeaderTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  analyticsHealthRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 4,
  },
  analyticsHealthCard: {
    flex: 1,
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    justifyContent: 'center',
  },
  analyticsHealthNumber: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    marginVertical: 3,
    letterSpacing: -0.3,
  },
  analyticsHealthStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  analyticsHealthStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  activityCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 6,
    marginBottom: 16,
  },
  barChartContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 140,
    paddingTop: 10,
  },
  barChartColumn: {
    alignItems: 'center',
    flex: 1,
  },
  barChartCount: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  barChartTrack: {
    width: 22,
    height: 90,
    backgroundColor: colors.surface,
    borderRadius: 11,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    alignItems: 'center',
  },
  barChartFill: {
    width: '100%',
    borderRadius: 11,
  },
  barChartDay: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 8,
    fontWeight: '600',
  },
  barChartDayActive: {
    color: colors.textPrimary,
    fontWeight: '800',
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
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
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
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
  },
  topPostsEmpty: {
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  topPostItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: colors.borderSubtle,
  },
  topPostRankNumber: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    width: 22,
  },
  topPostThumbnail: {
    width: 42,
    height: 42,
    borderRadius: 8,
    backgroundColor: colors.iconBg,
    marginRight: 12,
  },
  topPostDetails: {
    flex: 1,
  },
  topPostItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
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
});
