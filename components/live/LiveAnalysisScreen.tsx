import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import {
  fetchLiveStreamAnalytics,
  LiveStreamAnalyticsData,
  LiveViewerRecord,
} from '../../lib/live/liveStreamService';
import { LiveEndedSummaryPayload } from './LiveBroadcasterScreen';
import {
  fetchStreamAuctions,
  formatLiveTzs,
  LiveAuctionRecord,
  summarizeLiveSales,
} from '../../lib/live/liveAuctionService';
import { SlidePageOverlay } from '../common/SlidePageOverlay';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

interface LiveAnalysisScreenProps {
  summary: LiveEndedSummaryPayload | null;
  currentSeller: SellerProfile | null;
  followedSellerIds: string[];
  onClose: () => void;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onOpenSellerProfile: (seller: any) => void;
}

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    void Haptics.impactAsync(style);
  } catch {}
};

const formatDurationShort = (secs: number): string => {
  const safe = Math.max(0, Math.round(secs));
  if (safe < 60) return `${safe}s`;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
  }
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
};

const formatViewerWatch = (secs: number): string => {
  const safe = Math.max(0, Math.round(secs));
  if (safe < 60) return '< 1m';
  return `${Math.round(safe / 60)}m`;
};

const formatLocalSessionStamp = (isoDate?: string | null): string => {
  if (!isoDate) return '';
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
};

export const LiveAnalysisScreen: React.FC<LiveAnalysisScreenProps> = ({
  summary,
  currentSeller,
  followedSellerIds,
  onClose,
  onToggleFollow,
  onOpenSellerProfile,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [loading, setLoading] = useState(false);
  const [analytics, setAnalytics] = useState<LiveStreamAnalyticsData | null>(null);
  const [auctions, setAuctions] = useState<LiveAuctionRecord[]>([]);
  const [viewerTab, setViewerTab] = useState<'watch' | 'likes'>('watch');

  useEffect(() => {
    if (!summary?.stream?.id) {
      setAnalytics(null);
      setAuctions([]);
      return;
    }

    let active = true;
    setLoading(true);
    setViewerTab('watch');

    void Promise.all([
      fetchLiveStreamAnalytics({
        streamId: summary.stream.id,
        hostSellerId: String(currentSeller?.id || summary.stream.host_seller_id),
        fallbackStream: summary.stream,
        fallbackDurationSec: summary.durationSec,
        fallbackPeakViewers: summary.peakViewers,
        fallbackLikesCount: summary.likesCount,
        fallbackCommentsCount: summary.commentsCount,
      }),
      fetchStreamAuctions(summary.stream.id),
    ])
      .then(([res, auctionRows]) => {
        if (active) {
          setAnalytics(res);
          setAuctions(auctionRows);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    summary?.stream?.id,
    summary?.durationSec,
    summary?.peakViewers,
    summary?.likesCount,
    summary?.commentsCount,
    currentSeller?.id,
  ]);

  const salesSummary = useMemo(() => summarizeLiveSales(auctions), [auctions]);

  const sortedViewers = useMemo<LiveViewerRecord[]>(() => {
    const list = analytics?.viewers || [];
    if (viewerTab === 'likes') {
      return [...list].sort((a, b) => {
        const diff = Number(b.likes_sent || 0) - Number(a.likes_sent || 0);
        if (diff !== 0) return diff;
        return Number(b.watch_seconds || 0) - Number(a.watch_seconds || 0);
      });
    }
    return [...list].sort((a, b) => {
      const diff = Number(b.watch_seconds || 0) - Number(a.watch_seconds || 0);
      if (diff !== 0) return diff;
      return Number(b.likes_sent || 0) - Number(a.likes_sent || 0);
    });
  }, [analytics?.viewers, viewerTab]);

  const stream = analytics?.stream || summary?.stream;
  const durationSec = analytics?.durationSec ?? summary?.durationSec ?? 0;
  const totalViews = analytics?.totalViews ?? summary?.peakViewers ?? 0;
  const peakViewers = analytics?.peakViewers ?? summary?.peakViewers ?? 0;
  const likesCount = analytics?.likesCount ?? summary?.likesCount ?? 0;
  const commentsCount = analytics?.commentsCount ?? summary?.commentsCount ?? 0;
  const coHostsCount = analytics?.coHostsCount ?? 0;

  const sessionCover =
    stream?.cover_image ||
    stream?.pinned_listing_image ||
    stream?.host_avatar ||
    currentSeller?.avatar_url ||
    null;

  const sessionTitle =
    stream?.title?.trim() ||
    `${sanitizeDisplayName(currentSeller?.full_name || stream?.host_name, 'My')} Live`;

  const timestampStr = formatLocalSessionStamp(stream?.started_at);

  return (
    <SlidePageOverlay visible={Boolean(summary)} onClose={onClose} zIndex={430}>
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 10) }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerBackBtn}
            onPress={() => {
              triggerHaptic();
              onClose();
            }}
            hitSlop={10}
          >
            <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>LIVE analysis</Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 18 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Session Identity Row */}
          <View style={styles.heroRow}>
            {sessionCover ? (
              <Image
                source={{ uri: sessionCover }}
                style={styles.heroThumb}
                contentFit="cover"
              />
            ) : (
              <DefaultUserAvatar size={56} />
            )}
            <View style={styles.heroMeta}>
              <Text style={styles.heroTitle} numberOfLines={2}>
                {sessionTitle}
              </Text>
              <Text style={styles.heroSub}>
                {timestampStr ? `${timestampStr} · ` : ''}
                {formatDurationShort(durationSec)}
              </Text>
            </View>
          </View>

          {/* Top 3 Headline Metrics + Secondary Row */}
          <Text style={styles.sectionTitleOutside}>Performance</Text>
          <View style={styles.card}>
            <View style={styles.topMetricsRow}>
              <View style={styles.topMetricCol}>
                <Text style={styles.topMetricValue}>{totalViews}</Text>
                <Text style={styles.topMetricLabel}>Views</Text>
              </View>
              <View style={styles.topMetricCol}>
                <Text style={styles.topMetricValue}>{likesCount}</Text>
                <Text style={styles.topMetricLabel}>Likes</Text>
              </View>
              <View style={styles.topMetricCol}>
                <Text style={styles.topMetricValue}>{commentsCount}</Text>
                <Text style={styles.topMetricLabel}>Comments</Text>
              </View>
            </View>

            <View style={styles.hairline} />

            <View style={styles.secondaryMetricsRow}>
              <View style={styles.secondaryMetricItem}>
                <Text style={styles.secondaryVal}>{peakViewers}</Text>
                <Text style={styles.secondaryLabel}>Peak viewers</Text>
              </View>
              <View style={styles.secondaryMetricItem}>
                <Text style={styles.secondaryVal}>
                  {formatDurationShort(durationSec)}
                </Text>
                <Text style={styles.secondaryLabel}>Duration</Text>
              </View>
              <View style={styles.secondaryMetricItem}>
                <Text style={styles.secondaryVal}>{coHostsCount}</Text>
                <Text style={styles.secondaryLabel}>Co-hosts</Text>
              </View>
            </View>
          </View>

          {/* Live Sales Card (shown when any bids or live orders occurred) */}
          {(salesSummary.soldCount > 0 || salesSummary.totalBids > 0) && (
            <>
              <Text style={styles.sectionTitleOutside}>Live Sales</Text>
              <View style={styles.card}>
                <View style={styles.topMetricsRow}>
                  <View style={styles.topMetricCol}>
                    <Text style={styles.topMetricValue}>{salesSummary.soldCount}</Text>
                    <Text style={styles.topMetricLabel}>Items sold</Text>
                  </View>
                  <View style={styles.topMetricCol}>
                    <Text style={styles.topMetricValue}>{salesSummary.totalBids}</Text>
                    <Text style={styles.topMetricLabel}>Total bids</Text>
                  </View>
                </View>

                <View style={styles.hairline} />

                <View style={styles.salesRevRow}>
                  <Text style={styles.salesRevLabel}>Live revenue</Text>
                  <Text style={styles.salesRevValue}>
                    {formatLiveTzs(salesSummary.totalRevenueTzs)}
                  </Text>
                </View>

                {salesSummary.soldItems.length > 0 && (
                  <>
                    <View style={styles.hairline} />
                    {salesSummary.soldItems.map((sold) => (
                      <View key={sold.id} style={styles.soldItemRow}>
                        <View style={{ flex: 1, marginRight: 10 }}>
                          <Text style={styles.soldItemTitle} numberOfLines={1}>
                            {sold.title}
                          </Text>
                          <Text style={styles.soldItemBuyer} numberOfLines={1}>
                            {sold.mode === 'auction' ? 'Winner' : 'Buyer'}: {sold.buyerName}
                            {sold.bidsCount > 0 ? ` · ${sold.bidsCount} bids` : ''}
                          </Text>
                        </View>
                        <Text style={styles.soldItemPrice}>
                          {formatLiveTzs(sold.priceTzs)}
                        </Text>
                      </View>
                    ))}
                  </>
                )}
              </View>
            </>
          )}

          {/* Viewers List Card */}
          <Text style={styles.sectionTitleOutside}>Viewers</Text>
          <View style={styles.card}>
            <View style={styles.viewerTabsRow}>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setViewerTab('watch');
                }}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.viewerTabText,
                    viewerTab === 'watch' && styles.viewerTabTextActive,
                  ]}
                >
                  Most watch time
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setViewerTab('likes');
                }}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.viewerTabText,
                    viewerTab === 'likes' && styles.viewerTabTextActive,
                  ]}
                >
                  Most likes
                </Text>
              </TouchableOpacity>
            </View>

            {loading ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="small" color={colors.textPrimary} />
              </View>
            ) : sortedViewers.length === 0 ? (
              <View style={styles.emptyViewersWrap}>
                <Text style={styles.emptyViewersTitle}>No viewer profiles recorded</Text>
                <Text style={styles.emptyViewersSub}>
                  Signed-in viewers who join your live will appear here with their watch time.
                </Text>
              </View>
            ) : (
              <View style={styles.viewersList}>
                {sortedViewers.map((viewer) => {
                  const vid = String(viewer.viewer_seller_id);
                  const isSelf =
                    Boolean(currentSeller?.id) && String(currentSeller?.id) === vid;
                  const isFollowing = followedSellerIds.includes(vid);
                  const subStat =
                    viewerTab === 'likes'
                      ? `${Number(viewer.likes_sent || 0)} ${
                          Number(viewer.likes_sent || 0) === 1 ? 'like' : 'likes'
                        }`
                      : formatViewerWatch(viewer.watch_seconds);

                  return (
                    <View key={vid} style={styles.viewerRow}>
                      <TouchableOpacity
                        style={styles.viewerIdentity}
                        activeOpacity={0.75}
                        onPress={() => {
                          triggerHaptic();
                          onOpenSellerProfile({
                            id: vid,
                            full_name: viewer.viewer_name,
                            avatar_url: viewer.viewer_avatar || null,
                            is_verified: Boolean(viewer.viewer_verified),
                          });
                        }}
                      >
                        {viewer.viewer_avatar ? (
                          <Image
                            source={{ uri: viewer.viewer_avatar }}
                            style={styles.viewerAvatar}
                            contentFit="cover"
                          />
                        ) : (
                          <DefaultUserAvatar size={42} />
                        )}
                        <View style={styles.viewerTextCol}>
                          <View style={styles.viewerNameRow}>
                            <Text style={styles.viewerName} numberOfLines={1}>
                              {sanitizeDisplayName(viewer.viewer_name, 'Nia User')}
                            </Text>
                            {Boolean(viewer.viewer_verified) && (
                              <Image
                                source={require('../../assets/black-badge.png')}
                                style={styles.viewerVerifiedBadge}
                                contentFit="contain"
                                tintColor={colors.logoTint}
                              />
                            )}
                          </View>
                          <Text style={styles.viewerWatchText}>{subStat}</Text>
                        </View>
                      </TouchableOpacity>

                      {!isSelf && (
                        <TouchableOpacity
                          style={[
                            styles.followBtn,
                            isFollowing && styles.followingBtn,
                          ]}
                          onPress={() => {
                            triggerHaptic();
                            onToggleFollow(vid, viewer.viewer_name);
                          }}
                          activeOpacity={0.82}
                        >
                          <Text
                            style={[
                              styles.followBtnText,
                              isFollowing && styles.followingBtnText,
                            ]}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          <Text style={styles.timezoneNote}>
            Data is displayed in your local time zone.
          </Text>
        </ScrollView>
      </View>
    </SlidePageOverlay>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? colors.bg : '#F8FAFC',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 10,
      backgroundColor: isDark ? colors.bg : '#F8FAFC',
    },
    headerBackBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.2,
    },
    headerSpacer: {
      width: 36,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: 16,
      paddingTop: 6,
      gap: 14,
    },
    heroRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: 4,
    },
    heroThumb: {
      width: 56,
      height: 56,
      borderRadius: 12,
      backgroundColor: colors.surface,
    },
    heroMeta: {
      flex: 1,
    },
    heroTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 3,
    },
    heroSub: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    card: {
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      padding: 16,
      borderWidth: isDark ? 1 : 0,
      borderColor: colors.border,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.04,
      shadowRadius: 8,
      elevation: isDark ? 0 : 1,
    },
    topMetricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
    },
    topMetricCol: {
      flex: 1,
    },
    topMetricValue: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    topMetricLabel: {
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 2,
    },
    hairline: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginVertical: 14,
    },
    secondaryMetricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    secondaryMetricItem: {
      flex: 1,
    },
    secondaryVal: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    secondaryLabel: {
      fontSize: 11.5,
      fontWeight: '500',
      color: colors.textMuted,
      marginTop: 2,
    },
    sectionTitleOutside: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 4,
      marginBottom: -4,
      paddingHorizontal: 2,
    },
    viewerTabsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 18,
      marginBottom: 14,
    },
    viewerTabText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    viewerTabTextActive: {
      color: colors.textPrimary,
      fontWeight: '800',
    },
    loadingWrap: {
      paddingVertical: 24,
      alignItems: 'center',
    },
    emptyViewersWrap: {
      paddingVertical: 18,
      alignItems: 'center',
    },
    emptyViewersTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 4,
    },
    emptyViewersSub: {
      fontSize: 12.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 18,
    },
    viewersList: {
      gap: 14,
    },
    viewerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    viewerIdentity: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
    },
    viewerAvatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.surface,
    },
    viewerTextCol: {
      flex: 1,
    },
    viewerNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    viewerName: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    viewerVerifiedBadge: {
      width: 13,
      height: 13,
    },
    viewerWatchText: {
      fontSize: 12.5,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 1,
    },
    followBtn: {
      backgroundColor: '#EC265A',
      paddingHorizontal: 18,
      paddingVertical: 7,
      borderRadius: 8,
      minWidth: 84,
      alignItems: 'center',
    },
    followingBtn: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: colors.border,
    },
    followBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    followingBtnText: {
      color: colors.textPrimary,
    },
    timezoneNote: {
      fontSize: 12,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: 4,
    },
    salesRevRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
    },
    salesRevLabel: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    salesRevValue: {
      fontSize: 16,
      fontWeight: '800',
      color: '#059669',
    },
    soldItemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
    },
    soldItemTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    soldItemBuyer: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 2,
    },
    soldItemPrice: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
  });
