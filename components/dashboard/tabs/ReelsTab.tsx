import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../../types/marketplace';
import { useAudioPlayer } from '../../../hooks/useAudioPlayer';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../../lib/core/textNormalize';
import { POST_TYPOGRAPHY } from '../../../lib/core/typography';
import { trackListingEvent } from '../../../lib/commerce/analyticsService';
import { DefaultUserAvatar } from '../../common/DefaultUserAvatar';
import { SafetyActionsSheet } from '../../common/SafetyActionsSheet';
import { StoryVideoLayer } from '../../feed/StoryVideoLayer';
import { ReelsSkeleton } from '../../skeletons/ReelsSkeleton';
import { prewarmVideo } from '../../../lib/media/videoPlayerPool';
import { LiveStreamRecord } from '../../../lib/live/liveStreamService';

type ReelsForYouEntry =
  | { kind: 'video'; id: string; item: any }
  | { kind: 'live'; id: string; stream: LiveStreamRecord };

const { width: SCREEN_WIDTH, height: INITIAL_SCREEN_HEIGHT } = Dimensions.get('window');

interface ReelsTabProps {
  listings: any[];
  followingListings?: any[];
  currentSeller: SellerProfile | null;
  followedSellerIds: string[];
  savedListingIds: string[];
  isActive: boolean;
  loading?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  isPagerDragging?: boolean;
  onEndReached?: () => void;
  onOpenListingDetail: (item: any) => void;
  onOpenSellerProfile: (seller: any) => void;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onToggleSave: (listingId: string) => void;
  onOpenPostModal: () => void;
  onRecordView?: (item: any) => void;
  isListingBoostActive?: (item: any) => boolean;
  activeLiveStreams?: LiveStreamRecord[];
  onOpenLiveStream?: (stream: LiveStreamRecord) => void;
}

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    Haptics.impactAsync(style);
  } catch {}
};

const formatCount = (n?: number | null) => {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
};

const LiveSoundwaveBars: React.FC = () => {
  const bar1 = useRef(new Animated.Value(0.45)).current;
  const bar2 = useRef(new Animated.Value(1)).current;
  const bar3 = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    const createBarAnim = (
      val: Animated.Value,
      minScale: number,
      maxScale: number,
      duration: number
    ) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: maxScale,
            duration,
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: minScale,
            duration,
            useNativeDriver: true,
          }),
        ])
      );

    const a1 = createBarAnim(bar1, 0.35, 0.95, 380);
    const a2 = createBarAnim(bar2, 0.45, 1, 310);
    const a3 = createBarAnim(bar3, 0.3, 0.88, 430);
    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [bar1, bar2, bar3]);

  return (
    <View style={styles.liveWaveRow}>
      <Animated.View style={[styles.liveWaveBar, { transform: [{ scaleY: bar1 }] }]} />
      <Animated.View style={[styles.liveWaveBar, { transform: [{ scaleY: bar2 }] }]} />
      <Animated.View style={[styles.liveWaveBar, { transform: [{ scaleY: bar3 }] }]} />
    </View>
  );
};

export const ReelsTab: React.FC<ReelsTabProps> = ({
  listings,
  followingListings,
  currentSeller,
  followedSellerIds,
  isActive,
  loading = false,
  refreshing = false,
  onRefresh,
  isPagerDragging = false,
  onEndReached,
  onOpenListingDetail,
  onOpenSellerProfile,
  onToggleFollow,
  onOpenPostModal,
  onRecordView,
  activeLiveStreams = [],
  onOpenLiveStream,
}) => {
  const insets = useSafeAreaInsets();
  const { isMuted, toggleMute, setActivePost } = useAudioPlayer();

  const horizontalPagerRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const bottomTabBarHeight = 52 + Math.max(insets.bottom, 10);
  const [viewportHeight, setViewportHeight] = useState<number>(
    Math.max(460, INITIAL_SCREEN_HEIGHT - bottomTabBarHeight)
  );
  const [activeFeedTab, setActiveFeedTab] = useState<'for_you' | 'following'>('for_you');
  const [forYouActiveIndex, setForYouActiveIndex] = useState<number>(0);
  const [followingActiveIndex, setFollowingActiveIndex] = useState<number>(0);
  const [isManualPaused, setIsManualPaused] = useState<boolean>(false);
  const [safetyReelItem, setSafetyReelItem] = useState<any | null>(null);
  const countedViewIdsRef = useRef<Set<string>>(new Set());

  const forYouVideos = useMemo(
    () =>
      listings.filter(
        (item) => item?.media_type === 'video' && Boolean(item?.video_url)
      ),
    [listings]
  );

  const followingVideos = useMemo(() => {
    if (Array.isArray(followingListings)) {
      return followingListings.filter(
        (item) => item?.media_type === 'video' && Boolean(item?.video_url)
      );
    }
    return forYouVideos.filter((item) => {
      const sid = String(item?.sellers?.id || item?.seller_id || '');
      return Boolean(sid) && followedSellerIds.includes(sid);
    });
  }, [followingListings, forYouVideos, followedSellerIds]);

  // Mix active live streams smoothly into the Deals feed so users discover live sessions while scrolling
  const forYouFeedItems = useMemo<ReelsForYouEntry[]>(() => {
    const base: ReelsForYouEntry[] = forYouVideos.map((item) => ({
      kind: 'video',
      id: `fy_${String(item.id)}`,
      item,
    }));

    if (activeLiveStreams.length === 0) return base;
    if (base.length === 0) {
      return activeLiveStreams.map((stream) => ({
        kind: 'live',
        id: `live_${stream.id}`,
        stream,
      }));
    }

    const mixed: ReelsForYouEntry[] = [];
    let liveCursor = 0;

    for (let i = 0; i < base.length; i++) {
      mixed.push(base[i]);
      const shouldInsertLive = i === 0 || (i > 0 && (i + 1) % 4 === 0);
      if (shouldInsertLive && liveCursor < activeLiveStreams.length) {
        const stream = activeLiveStreams[liveCursor++];
        mixed.push({
          kind: 'live',
          id: `live_${stream.id}`,
          stream,
        });
      }
    }

    while (liveCursor < activeLiveStreams.length) {
      const stream = activeLiveStreams[liveCursor++];
      mixed.push({
        kind: 'live',
        id: `live_${stream.id}`,
        stream,
      });
    }

    return mixed;
  }, [forYouVideos, activeLiveStreams]);

  useEffect(() => {
    setIsManualPaused(false);
  }, [activeFeedTab, forYouActiveIndex, followingActiveIndex, isActive]);

  useEffect(() => {
    if (forYouActiveIndex >= forYouFeedItems.length && forYouFeedItems.length > 0) {
      setForYouActiveIndex(0);
    }
  }, [forYouFeedItems.length, forYouActiveIndex]);

  useEffect(() => {
    if (followingActiveIndex >= followingVideos.length && followingVideos.length > 0) {
      setFollowingActiveIndex(0);
    }
  }, [followingVideos.length, followingActiveIndex]);

  // Prewarm next 2 reels so vertical swiping starts playback instantly
  useEffect(() => {
    if (!isActive) return;
    if (activeFeedTab === 'for_you') {
      for (let offset = 1; offset <= 2; offset++) {
        const nextEntry = forYouFeedItems[forYouActiveIndex + offset];
        if (nextEntry?.kind === 'video' && nextEntry.item?.video_url) {
          prewarmVideo(nextEntry.item.video_url);
        }
      }
    } else {
      for (let offset = 1; offset <= 2; offset++) {
        const nextReel = followingVideos[followingActiveIndex + offset];
        if (nextReel?.video_url) {
          prewarmVideo(nextReel.video_url);
        }
      }
    }
  }, [isActive, activeFeedTab, forYouActiveIndex, followingActiveIndex, forYouFeedItems, followingVideos]);

  // Sync active reel music soundtrack (replaces video sound when song is attached)
  useEffect(() => {
    if (!isActive || isManualPaused) {
      if (isActive && isManualPaused) {
        setActivePost(null);
      }
      return;
    }

    const activeItem =
      activeFeedTab === 'for_you'
        ? forYouFeedItems[forYouActiveIndex]?.kind === 'video'
          ? (forYouFeedItems[forYouActiveIndex] as { kind: 'video'; item: any }).item
          : null
        : followingVideos[followingActiveIndex];

    if (!activeItem) {
      setActivePost(null);
      return;
    }

    const track =
      activeItem.music_track ||
      activeItem.attributes?.music_track ||
      (activeItem.music_url
        ? {
            id: String(activeItem.id),
            title: activeItem.music_title || 'Soundtrack',
            artist: activeItem.music_artist || 'Artist',
            previewUrl: activeItem.music_url,
            startTimeSec: activeItem.music_start_time || 0,
          }
        : null);

    if (track?.previewUrl) {
      setActivePost({
        id: String(activeItem.id),
        url: track.previewUrl,
        startTimeSec: track.startTimeSec || 0,
        title: track.title,
        artist: track.artist,
      });
    } else {
      setActivePost(null);
    }
  }, [
    isActive,
    isManualPaused,
    activeFeedTab,
    forYouActiveIndex,
    followingActiveIndex,
    forYouFeedItems,
    followingVideos,
    setActivePost,
  ]);

  // Auto-count a real qualified view after 2.5s of active watch time (deduplicated per session)
  useEffect(() => {
    if (!isActive || isManualPaused || !onRecordView) return;
    const activeItem =
      activeFeedTab === 'for_you'
        ? forYouFeedItems[forYouActiveIndex]?.kind === 'video'
          ? (forYouFeedItems[forYouActiveIndex] as { kind: 'video'; item: any }).item
          : null
        : followingVideos[followingActiveIndex];
    if (!activeItem?.id) return;

    const itemId = String(activeItem.id);
    if (countedViewIdsRef.current.has(itemId)) return;

    const timer = setTimeout(() => {
      countedViewIdsRef.current.add(itemId);
      onRecordView(activeItem);
    }, 2500);

    return () => clearTimeout(timer);
  }, [
    isActive,
    isManualPaused,
    activeFeedTab,
    forYouActiveIndex,
    followingActiveIndex,
    forYouFeedItems,
    followingVideos,
    onRecordView,
  ]);

  const handleSelectFeedTab = (tab: 'for_you' | 'following') => {
    if (tab === activeFeedTab) return;
    triggerHaptic();
    setActiveFeedTab(tab);
    horizontalPagerRef.current?.scrollTo({
      x: tab === 'for_you' ? 0 : SCREEN_WIDTH,
      animated: true,
    });
  };

  const handleHorizontalMomentumEnd = (e: any) => {
    const offsetX = e?.nativeEvent?.contentOffset?.x ?? 0;
    const page = Math.round(offsetX / (SCREEN_WIDTH || 1));
    const nextTab: 'for_you' | 'following' = page >= 1 ? 'following' : 'for_you';
    if (nextTab !== activeFeedTab) {
      triggerHaptic();
      setActiveFeedTab(nextTab);
    }
  };

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 70,
    waitForInteraction: false,
  }).current;

  const onForYouViewableChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const firstVisible = viewableItems.find(
        (v) => typeof v.index === 'number' && v.index !== null
      );
      if (firstVisible && typeof firstVisible.index === 'number') {
        setForYouActiveIndex(firstVisible.index);
      }
    }
  ).current;

  const onFollowingViewableChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const firstVisible = viewableItems.find(
        (v) => typeof v.index === 'number' && v.index !== null
      );
      if (firstVisible && typeof firstVisible.index === 'number') {
        setFollowingActiveIndex(firstVisible.index);
      }
    }
  ).current;

  const handleCallSeller = (item: any) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const sellerObj = item?.sellers || {};
    const phone = sellerObj.phone || sellerObj.whatsapp_phone;
    if (!phone) {
      onOpenListingDetail(item);
      return;
    }

    trackListingEvent({
      listingId: String(item.id),
      sellerId: sellerObj.id || item.seller_id,
      eventType: 'call',
      currentSellerId: currentSeller?.id,
    }).catch(() => {});

    const cleaned = String(phone).replace(/[^+\d]/g, '');
    Linking.openURL(`tel:${cleaned}`).catch(() => {
      onOpenListingDetail(item);
    });
  };

  const renderReelCard = useCallback(
    (item: any, index: number, feedKind: 'for_you' | 'following') => {
      const sellerObj = item?.sellers || {
        id: item?.seller_id,
        full_name: 'Nia Seller',
      };
      const sellerId = String(sellerObj.id || item?.seller_id || '');
      const isOwn =
        Boolean(currentSeller?.id) &&
        String(currentSeller?.id) === sellerId;
      const isFollowing = followedSellerIds.includes(sellerId);
      const activeIdxForFeed =
        feedKind === 'for_you' ? forYouActiveIndex : followingActiveIndex;
      const isCurrentReel =
        isActive && activeFeedTab === feedKind && index === activeIdxForFeed;
      const posterUri =
        item?.thumbnail_url ||
        (Array.isArray(item?.images) && item.images[0]) ||
        item?.image_url ||
        null;
      const hasAttachedMusic = Boolean(
        item?.music_track?.previewUrl ||
          item?.attributes?.music_track?.previewUrl ||
          item?.music_url
      );

      return (
        <View
          style={{
            width: SCREEN_WIDTH,
            height: viewportHeight,
            backgroundColor: '#000000',
          }}
        >
          {/* FULL-SCREEN VIDEO CANVAS ABOVE BOTTOM TAB BAR */}
          <Pressable
            style={{ width: SCREEN_WIDTH, height: viewportHeight }}
            onPress={() => {
              triggerHaptic();
              setIsManualPaused((prev) => !prev);
            }}
          >
            <StoryVideoLayer
              uri={item.video_url}
              posterUri={posterUri}
              style={{ width: SCREEN_WIDTH, height: viewportHeight }}
              contentFit="cover"
              surfaceType="textureView"
              paused={!isCurrentReel || isManualPaused}
              muted={isMuted || hasAttachedMusic}
              loop={true}
            />

            {isCurrentReel && isManualPaused && (
              <View style={styles.centerPauseOverlay} pointerEvents="none">
                <View style={styles.centerPauseCircle}>
                  <Ionicons
                    name="play"
                    size={30}
                    color="#FFFFFF"
                    style={{ marginLeft: 3 }}
                  />
                </View>
              </View>
            )}
          </Pressable>

          {/* BOTTOM COMMERCE & ACTION OVERLAY */}
          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0.85)']}
            style={styles.bottomGradient}
            pointerEvents="box-none"
          >
            <View style={styles.bottomRow} pointerEvents="box-none">
              {/* LEFT: SELLER ROW -> PRODUCT TITLE */}
              <View style={styles.leftStack} pointerEvents="box-none">
                <View style={styles.sellerRow}>
                  <TouchableOpacity
                    style={styles.sellerIdentityBtn}
                    onPress={() => {
                      triggerHaptic();
                      onOpenSellerProfile(sellerObj);
                    }}
                    activeOpacity={0.8}
                  >
                    {sellerObj.avatar_url ? (
                      <Image
                        source={{ uri: sellerObj.avatar_url }}
                        style={styles.sellerAvatar}
                        contentFit="cover"
                      />
                    ) : (
                      <DefaultUserAvatar size={34} />
                    )}
                    <Text style={styles.sellerName} numberOfLines={1}>
                      {sanitizeDisplayName(sellerObj.full_name, 'Nia Seller')}
                    </Text>
                    {Boolean(sellerObj.is_verified) && (
                      <Image
                        source={require('../../../assets/black-badge.png')}
                        style={styles.verifiedBadge}
                        contentFit="contain"
                        tintColor="#FFFFFF"
                      />
                    )}
                  </TouchableOpacity>

                  {!isOwn && Boolean(sellerId) && !isFollowing && (
                    <TouchableOpacity
                      style={styles.followPill}
                      onPress={() => {
                        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                        onToggleFollow(sellerId, sellerObj.full_name);
                      }}
                      activeOpacity={0.82}
                    >
                      <Text style={styles.followPillText}>Follow</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <TouchableOpacity
                  style={styles.productTitleRow}
                  onPress={() => {
                    triggerHaptic();
                    onOpenListingDetail(item);
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.productTitle, { flexShrink: 1 }]} numberOfLines={2}>
                    {sanitizeListingTitle(item.title, 'Product Item')}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color="rgba(255,255,255,0.85)"
                    style={styles.productTitleChevron}
                  />
                </TouchableOpacity>
              </View>

              {/* RIGHT VERTICAL STRIP (VIEWS, CALL, ORDERS, MUSIC) */}
              <View style={styles.rightRail}>
                <TouchableOpacity
                  style={styles.railActionBtn}
                  onPress={() => {
                    triggerHaptic();
                    onOpenListingDetail(item);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="eye-outline"
                    size={28}
                    color="#FFFFFF"
                    style={styles.railIconShadow}
                  />
                  <Text style={styles.railValueText}>
                    {formatCount(item.views_count || 0)}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.railActionBtn}
                  onPress={() => handleCallSeller(item)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="call-outline"
                    size={26}
                    color="#FFFFFF"
                    style={styles.railIconShadow}
                  />
                  <Text style={styles.railValueText}>
                    {formatCount(item.calls_count || 0)}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.railActionBtn}
                  onPress={() => {
                    triggerHaptic();
                    onOpenListingDetail(item);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="bag-handle-outline"
                    size={26}
                    color="#FFFFFF"
                    style={styles.railIconShadow}
                  />
                  <Text style={styles.railValueText}>
                    {formatCount(item.orders_count || item.texts_count || 0)}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.railActionBtn}
                  onPress={() => {
                    triggerHaptic();
                    toggleMute();
                  }}
                  activeOpacity={0.8}
                  accessibilityLabel={isMuted ? 'Unmute video' : 'Mute video'}
                >
                  <Ionicons
                    name={isMuted ? 'volume-mute-outline' : 'volume-high-outline'}
                    size={26}
                    color="#FFFFFF"
                    style={styles.railIconShadow}
                  />
                </TouchableOpacity>

                {!isOwn && (
                  <TouchableOpacity
                    style={styles.railActionBtn}
                    onPress={() => {
                      triggerHaptic();
                      setSafetyReelItem(item);
                    }}
                    activeOpacity={0.8}
                    accessibilityLabel="Report or block options"
                  >
                    <Ionicons
                      name="ellipsis-horizontal"
                      size={24}
                      color="#FFFFFF"
                      style={styles.railIconShadow}
                    />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </LinearGradient>
        </View>
      );
    },
    [
      viewportHeight,
      isActive,
      activeFeedTab,
      forYouActiveIndex,
      followingActiveIndex,
      isManualPaused,
      isMuted,
      currentSeller?.id,
      followedSellerIds,
    ]
  );

  const renderLiveDiscoveryCard = useCallback(
    (stream: LiveStreamRecord) => {
      const previewUri =
        stream.cover_image || stream.pinned_listing_image || stream.host_avatar || null;
      const hostName = sanitizeDisplayName(stream.host_name, 'Nia Seller');
      const customTitle = sanitizeListingTitle(stream.title, '');
      const showCustomTitle = Boolean(customTitle && customTitle !== `${hostName} Live`);

      return (
        <Pressable
          style={{
            width: SCREEN_WIDTH,
            height: viewportHeight,
            backgroundColor: '#0F172A',
            overflow: 'hidden',
          }}
          onPress={() => {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            onOpenLiveStream?.(stream);
          }}
        >
          {previewUri ? (
            <Image
              source={{ uri: previewUri }}
              style={styles.liveCardCover}
              contentFit="cover"
            />
          ) : (
            <View style={styles.liveCardFallbackBg}>
              <DefaultUserAvatar size={108} />
            </View>
          )}

          <LinearGradient
            colors={['rgba(0,0,0,0.32)', 'rgba(0,0,0,0.06)', 'rgba(0,0,0,0.78)']}
            locations={[0, 0.48, 1]}
            style={styles.liveCardGradient}
          >
            <View style={styles.liveCardFooterStack}>
              <View style={styles.liveCardTapRow}>
                <View style={styles.liveCardTapLine} />
                <View style={styles.liveCardTapPrompt}>
                  <LiveSoundwaveBars />
                  <Text style={styles.liveCardTapText}>Tap to watch LIVE</Text>
                </View>
                <View style={styles.liveCardTapLine} />
              </View>

              <View style={styles.liveCardBottomLeft}>
                <View style={styles.liveNowBadge}>
                  <Text style={styles.liveNowBadgeText}>LIVE now</Text>
                </View>

                <View style={styles.liveCardNameRow}>
                  <Text style={styles.liveCardHostName} numberOfLines={1}>
                    {hostName}
                  </Text>
                  {Boolean(stream.host_verified) && (
                    <Image
                      source={require('../../../assets/black-badge.png')}
                      style={styles.verifiedBadge}
                      contentFit="contain"
                      tintColor="#FFFFFF"
                    />
                  )}
                </View>

                {showCustomTitle && (
                  <Text style={styles.liveCardSubtitle} numberOfLines={1}>
                    {customTitle}
                  </Text>
                )}
              </View>
            </View>
          </LinearGradient>
        </Pressable>
      );
    },
    [viewportHeight, onOpenLiveStream]
  );

  const renderForYouItem = useCallback(
    ({ item, index }: { item: ReelsForYouEntry; index: number }) =>
      item.kind === 'live'
        ? renderLiveDiscoveryCard(item.stream)
        : renderReelCard(item.item, index, 'for_you'),
    [renderReelCard, renderLiveDiscoveryCard]
  );

  const renderFollowingItem = useCallback(
    ({ item, index }: { item: any; index: number }) =>
      renderReelCard(item, index, 'following'),
    [renderReelCard]
  );

  if (loading && forYouVideos.length === 0) {
    return <ReelsSkeleton />;
  }

  return (
    <View style={styles.root}>
      {/* FLOATING TOP CENTER HEADER (INSTAGRAM POSITION, NO DASH, NO RIGHT ICON) */}
      <LinearGradient
        colors={['rgba(0,0,0,0.52)', 'transparent']}
        style={[
          styles.topHeader,
          { paddingTop: Math.max(insets.top + 4, Platform.OS === 'android' ? 10 : 44) },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.topCenterTabs}>
          <TouchableOpacity
            style={styles.topTabBtn}
            onPress={() => handleSelectFeedTab('for_you')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.topTabText,
                activeFeedTab === 'for_you' && styles.topTabTextActive,
              ]}
            >
              Deals
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.topTabBtn}
            onPress={() => handleSelectFeedTab('following')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.topTabText,
                activeFeedTab === 'following' && styles.topTabTextActive,
              ]}
            >
              Favourites
            </Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* FULL REELS VIEWPORT CONTAINER SITTING CLEANLY ABOVE BOTTOM TAB BAR */}
      <View
        style={[styles.viewportWrap, { marginBottom: bottomTabBarHeight }]}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 200 && h !== viewportHeight) {
            setViewportHeight(h);
          }
        }}
      >
        <ScrollView
          ref={horizontalPagerRef}
          horizontal
          pagingEnabled
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}
          bounces={false}
          directionalLockEnabled
          nestedScrollEnabled
          onMomentumScrollEnd={handleHorizontalMomentumEnd}
          scrollEventThrottle={16}
          style={{ width: SCREEN_WIDTH, height: viewportHeight }}
        >
          {/* PAGE 0: FOR YOU */}
          <View style={{ width: SCREEN_WIDTH, height: viewportHeight }}>
            {forYouFeedItems.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons
                  name="videocam-outline"
                  size={38}
                  color="rgba(255,255,255,0.48)"
                  style={styles.emptyIcon}
                />
                <Text style={styles.emptyTitle}>No deals yet</Text>
                <Text style={styles.emptySub}>Be the first to share a video.</Text>
                <TouchableOpacity
                  style={styles.emptyCreateBtn}
                  onPress={() => {
                    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                    onOpenPostModal();
                  }}
                  activeOpacity={0.82}
                >
                  <Ionicons name="add" size={16} color="#FFFFFF" style={{ marginRight: 5 }} />
                  <Text style={styles.emptyCreateBtnText}>Post video</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <FlatList
                data={forYouFeedItems}
                keyExtractor={(item) => item.id}
                renderItem={renderForYouItem}
                pagingEnabled
                snapToInterval={viewportHeight}
                snapToAlignment="start"
                decelerationRate="fast"
                showsVerticalScrollIndicator={false}
                scrollEnabled={!isPagerDragging}
                nestedScrollEnabled
                getItemLayout={(_data, index) => ({
                  length: viewportHeight,
                  offset: viewportHeight * index,
                  index,
                })}
                viewabilityConfig={viewabilityConfig}
                onViewableItemsChanged={onForYouViewableChanged}
                windowSize={3}
                maxToRenderPerBatch={2}
                initialNumToRender={2}
                removeClippedSubviews={Platform.OS === 'android'}
                onEndReached={onEndReached}
                onEndReachedThreshold={0.4}
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing && activeFeedTab === 'for_you'}
                      onRefresh={onRefresh}
                      tintColor="#FFFFFF"
                      colors={['#FFFFFF']}
                      progressBackgroundColor="#1E293B"
                    />
                  ) : undefined
                }
              />
            )}
          </View>

          {/* PAGE 1: FOLLOWING */}
          <View style={{ width: SCREEN_WIDTH, height: viewportHeight }}>
            {followingVideos.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons
                  name="heart-outline"
                  size={38}
                  color="rgba(255,255,255,0.48)"
                  style={styles.emptyIcon}
                />
                <Text style={styles.emptyTitle}>No favourites yet</Text>
                <Text style={styles.emptySub}>Follow sellers to see their deals.</Text>
                <TouchableOpacity
                  style={styles.emptyCreateBtn}
                  onPress={() => handleSelectFeedTab('for_you')}
                  activeOpacity={0.82}
                >
                  <Text style={styles.emptyCreateBtnText}>Browse deals</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <FlatList
                data={followingVideos}
                keyExtractor={(item) => `fl_${String(item.id)}`}
                renderItem={renderFollowingItem}
                pagingEnabled
                snapToInterval={viewportHeight}
                snapToAlignment="start"
                decelerationRate="fast"
                showsVerticalScrollIndicator={false}
                scrollEnabled={!isPagerDragging}
                nestedScrollEnabled
                getItemLayout={(_data, index) => ({
                  length: viewportHeight,
                  offset: viewportHeight * index,
                  index,
                })}
                viewabilityConfig={viewabilityConfig}
                onViewableItemsChanged={onFollowingViewableChanged}
                windowSize={3}
                maxToRenderPerBatch={2}
                initialNumToRender={2}
                removeClippedSubviews={Platform.OS === 'android'}
                onEndReached={onEndReached}
                onEndReachedThreshold={0.4}
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing && activeFeedTab === 'following'}
                      onRefresh={onRefresh}
                      tintColor="#FFFFFF"
                      colors={['#FFFFFF']}
                      progressBackgroundColor="#1E293B"
                    />
                  ) : undefined
                }
              />
            )}
          </View>
        </ScrollView>
      </View>

      <SafetyActionsSheet
        visible={Boolean(safetyReelItem)}
        onClose={() => setSafetyReelItem(null)}
        targetType="listing"
        targetId={String(safetyReelItem?.id || '')}
        targetSellerId={
          safetyReelItem?.sellers?.id || safetyReelItem?.seller_id
            ? String(safetyReelItem?.sellers?.id || safetyReelItem?.seller_id)
            : null
        }
        targetSellerName={safetyReelItem?.sellers?.full_name || null}
        currentSellerId={currentSeller?.id ? String(currentSeller.id) : null}
        onBlockedSeller={() => setSafetyReelItem(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewportWrap: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingBottom: 14,
    zIndex: 25,
  },
  topCenterTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 22,
  },
  topTabBtn: {
    alignItems: 'center',
    paddingVertical: 2,
  },
  topTabText: {
    fontSize: 18,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.58)',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  topTabTextActive: {
    fontWeight: '800',
    color: '#FFFFFF',
  },
  centerPauseOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPauseCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 48,
    paddingBottom: 14,
    paddingHorizontal: 16,
    zIndex: 20,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  leftStack: {
    flex: 1,
    paddingRight: 16,
    paddingBottom: 4,
  },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 10,
  },
  sellerIdentityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 8,
  },
  sellerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: '#1E293B',
  },
  sellerName: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  verifiedBadge: {
    width: 14,
    height: 14,
  },
  followPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1.2,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'transparent',
  },
  followPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  productTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  productTitle: {
    ...POST_TYPOGRAPHY.feedTitle,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  productTitleChevron: {
    marginLeft: 4,
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  rightRail: {
    alignItems: 'center',
    gap: 18,
    paddingBottom: 4,
  },
  railActionBtn: {
    alignItems: 'center',
    gap: 3,
  },
  railIconShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  railValueText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyIcon: {
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13.5,
    color: 'rgba(255,255,255,0.55)',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  emptyCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  emptyCreateBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  liveCardCover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  liveCardFallbackBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B',
  },
  liveCardGradient: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  liveCardFooterStack: {
    width: '100%',
  },
  liveCardTapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    gap: 12,
    paddingHorizontal: 8,
  },
  liveCardTapLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  liveCardTapPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveWaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 15,
    gap: 2.5,
  },
  liveWaveBar: {
    width: 2.5,
    height: 14,
    borderRadius: 1.5,
    backgroundColor: '#FFFFFF',
  },
  liveCardTapText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.1,
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  liveCardBottomLeft: {
    alignItems: 'flex-start',
    paddingRight: 20,
  },
  liveNowBadge: {
    backgroundColor: '#EC265A',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 5,
    marginBottom: 8,
  },
  liveNowBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  liveCardNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveCardHostName: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  liveCardSubtitle: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 13.5,
    fontWeight: '500',
    marginTop: 3,
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
