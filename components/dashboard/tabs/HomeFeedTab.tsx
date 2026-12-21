import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  RefreshControl,
  Dimensions,
  Platform,
  ActivityIndicator,
  Animated,
  Easing,
  LayoutAnimation,
  Image as RNImage,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile, Listing, SocialFeedTab } from '../../../types/marketplace';
import { SkeletonImage } from '../../common/SkeletonImage';
import { Skeleton } from '../../common/Skeleton';
import { DefaultUserAvatar } from '../../common/DefaultUserAvatar';
import { FeedSkeleton } from '../../skeletons/FeedSkeleton';
import { MusicTrack } from '../../../lib/media/musicService';
import { FeedSoundPill } from '../../feed/FeedSoundPill';
import { PostOptionsSheet } from '../../feed/PostOptionsSheet';
import { useAudioPlayer } from '../../../hooks/useAudioPlayer';
import { StoryViewerModal, StoryItem } from '../../feed/StoryViewerModal';
import { PublicProfileModal } from '../../profile/PublicProfileModal';
import { StoryVideoLayer } from '../../feed/StoryVideoLayer';
import { StoryGroup } from '../../../lib/media/storyService';
import { LiveStreamRecord } from '../../../lib/live/liveStreamService';
import { prewarmVideo } from '../../../lib/media/videoPlayerPool';
import {
  SuggestedSellersCarousel,
  SuggestedSellerItem,
} from '../../feed/SuggestedSellersCarousel';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../../lib/core/textNormalize';
import { POST_TYPOGRAPHY } from '../../../lib/core/typography';
import {
  MEDIA_MAX_VIDEO_RATIO,
  clampMediaRatio,
  getCachedMediaRatio,
  setCachedMediaRatio,
  getListingStoredMediaRatio,
  getListingPrimaryMediaKey,
  backfillListingMediaRatio,
} from '../../../lib/media/mediaRatioCache';

type FeedEntry =
  | { type: 'post'; id: string; data: any }
  | { type: 'suggested_sellers'; id: string };

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const FEED_MAX_PHOTO_HEIGHT = Math.round(SCREEN_HEIGHT * 0.62);
const FEED_MAX_VIDEO_HEIGHT = Math.round(SCREEN_HEIGHT * 0.66);

interface HomeFeedTabProps {
  currentSeller: SellerProfile | null;
  followedSellerIds: string[];
  followedSellers: any[];
  allSellers?: SellerProfile[];
  forYouListings: any[];
  followingListings?: any[];
  feedTab?: SocialFeedTab;
  setFeedTab?: (tab: SocialFeedTab) => void;
  selectedStorySellerId: string | null;
  setSelectedStorySellerId: React.Dispatch<React.SetStateAction<string | null>>;
  loading?: boolean;
  refreshing: boolean;
  programmaticRefreshing?: boolean;
  onRefresh: () => void;
  isPagerDragging?: boolean;
  onScroll?: (e: any) => void;
  onSelectFeedTab?: (tab: SocialFeedTab) => void;
  onOpenSearch: () => void;
  onOpenProfile: () => void;
  onOpenListingDetail: (item: any) => void;
  onOpenSellerProfile?: (seller: any) => void;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  isListingBoostActive: (item: any) => boolean;
  onOpenPostModal: () => void;
  scrollTrigger?: number;
  onEndReached?: () => void;
  loadingMore?: boolean;
  isActive?: boolean;
  userStories?: StoryItem[];
  communityStoryGroups?: StoryGroup[];
  isLoadingStories?: boolean;
  onMarkStoryViewed?: (storyId: string) => void;
  onPublishStory?: (story: StoryItem) => void;
  onDeleteStory?: (storyId: string) => void;
  onOpenCreateStoryCamera?: () => void;
  activeLiveStreams?: LiveStreamRecord[];
  onOpenLiveStream?: (stream: LiveStreamRecord) => void;
  matchedContacts?: SuggestedSellerItem[];
  isContactsSynced?: boolean;
  isSyncingContacts?: boolean;
  onSyncContacts?: () => void;
  renderInlineListingDetail?: (listing: any, onCloseDetail: () => void) => React.ReactNode;
}

const StoriesBar = React.memo(({
  currentSeller,
  hasOwnStory,
  storyGroups = [],
  activeLiveStreams = [],
  isLoadingStories = false,
  onSelectStoryGroup,
  onSelectLiveStream,
  onViewOwnStory,
  onOpenCreateStory,
}: {
  currentSeller: SellerProfile | null;
  hasOwnStory: boolean;
  storyGroups?: StoryGroup[];
  activeLiveStreams?: LiveStreamRecord[];
  isLoadingStories?: boolean;
  onSelectStoryGroup: (group: StoryGroup) => void;
  onSelectLiveStream?: (stream: LiveStreamRecord) => void;
  onViewOwnStory: () => void;
  onOpenCreateStory: () => void;
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const liveHostIds = useMemo(
    () => new Set(activeLiveStreams.map((s) => String(s.host_seller_id))),
    [activeLiveStreams]
  );
  const filteredStoryGroups = useMemo(
    () => storyGroups.filter((g) => !liveHostIds.has(String(g.sellerId))),
    [storyGroups, liveHostIds]
  );

  return (
    <View style={styles.storiesContainer}>
      {/* 1. HORIZONTAL SCROLL FOR LIVE SELLERS & 24H STORIES (Passing behind sticky left) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.storiesScrollContent}
        nestedScrollEnabled={true}
        directionalLockEnabled={true}
      >
        {activeLiveStreams.map((stream) => (
          <TouchableOpacity
            key={`live_${stream.id}`}
            style={styles.storyItem}
            onPress={() => onSelectLiveStream?.(stream)}
            activeOpacity={0.82}
          >
            <View style={styles.storyYourAvatarContainer}>
              <View style={[styles.storyAvatarRing, styles.liveStoryAvatarRing]}>
                {stream.host_avatar ? (
                  <View style={styles.storyAvatarClip}>
                    <Image
                      source={{ uri: stream.host_avatar }}
                      style={styles.storyAvatarImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={0}
                    />
                  </View>
                ) : (
                  <DefaultUserAvatar size={60} />
                )}
              </View>
              <View style={styles.liveStoryBadge}>
                <Text style={styles.liveStoryBadgeText}>LIVE</Text>
              </View>
            </View>
            <Text
              style={[styles.storySellerName, styles.storySellerNameActive]}
              numberOfLines={1}
            >
              {sanitizeDisplayName(stream.host_name, 'Live')}
            </Text>
          </TouchableOpacity>
        ))}
        {isLoadingStories && filteredStoryGroups.length === 0 && activeLiveStreams.length === 0
          ? [0, 1, 2, 3].map((idx) => (
              <View key={`story-skel-${idx}`} style={styles.storyItem}>
                <View style={{ padding: 3, alignItems: 'center', justifyContent: 'center' }}>
                  <Skeleton width={64} height={64} borderRadius={32} />
                </View>
                <Skeleton width={50} height={10} borderRadius={5} style={{ marginTop: 6 }} />
              </View>
            ))
          : filteredStoryGroups.map((group) => {
          return (
            <TouchableOpacity
              key={group.sellerId}
              style={styles.storyItem}
              onPress={() => onSelectStoryGroup(group)}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.storyAvatarRing,
                  !group.hasUnseen && { borderColor: colors.border },
                ]}
              >
                {group.sellerAvatar ? (
                  <View style={styles.storyAvatarClip}>
                    <Image
                      source={{ uri: group.sellerAvatar }}
                      style={styles.storyAvatarImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={0}
                    />
                  </View>
                ) : (
                  <DefaultUserAvatar size={60} />
                )}
              </View>
              <Text
                style={[
                  styles.storySellerName,
                  group.hasUnseen && styles.storySellerNameActive,
                ]}
                numberOfLines={1}
              >
                {group.sellerName}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* 2. STICKY "YOUR STORY" ANCHORED PERMANENTLY ON THE LEFT */}
      <View style={styles.stickyYourStoryContainer}>
        <TouchableOpacity
          style={styles.storyItem}
          onPress={hasOwnStory ? onViewOwnStory : onOpenCreateStory}
          activeOpacity={0.8}
        >
          <View style={styles.storyYourAvatarContainer}>
            <View
              style={[
                styles.storyAvatarRing,
                !hasOwnStory && styles.storyAvatarRingInactive,
              ]}
            >
              {currentSeller?.avatar_url ? (
                <View style={styles.storyAvatarClip}>
                  <Image
                    source={{ uri: currentSeller.avatar_url }}
                    style={styles.storyAvatarImage}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={0}
                  />
                </View>
              ) : (
                <DefaultUserAvatar size={60} />
              )}
            </View>
            <TouchableOpacity
              style={styles.storyAddBadge}
              onPress={(e) => {
                e.stopPropagation?.();
                onOpenCreateStory();
              }}
              activeOpacity={0.85}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="add" size={15} color={colors.primaryText} />
            </TouchableOpacity>
          </View>
          <Text style={styles.storySellerName} numberOfLines={1}>
            Your story
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});
StoriesBar.displayName = 'StoriesBar';

// -------------------------------------------------------------
// POST CARD MULTI-IMAGE CAROUSEL WITH INSTAGRAM COUNTER
// -------------------------------------------------------------
const FeedCardImageCarousel = ({
  images,
  posterUri,
  videoUrl,
  isCardActive = false,
  isMuted = false,
  onToggleVideoMute,
  isBoosted,
  isSold,
  onPress,
  musicTrack,
  listingId,
  storedMediaRatio,
  isThisPlaying = false,
  onToggleSpeaker,
}: {
  images: string[];
  posterUri?: string | null;
  videoUrl?: string | null;
  isCardActive?: boolean;
  isMuted?: boolean;
  onToggleVideoMute?: () => void;
  isBoosted?: boolean;
  isSold?: boolean;
  onPress: () => void;
  musicTrack?: MusicTrack | null;
  listingId?: string;
  storedMediaRatio?: number | null;
  isThisPlaying?: boolean;
  onToggleSpeaker?: () => void;
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerWidth = SCREEN_WIDTH;
  const isVideo = Boolean(videoUrl);
  const primaryMediaKey = videoUrl ? (posterUri || images[0] || videoUrl) : (images[0] || '');
  const defaultRatio = isVideo ? MEDIA_MAX_VIDEO_RATIO : 1.0;

  const [resolvedEntry, setResolvedEntry] = useState<{ key: string; ratio: number } | null>(null);
  const activeResolved =
    resolvedEntry && resolvedEntry.key === primaryMediaKey ? resolvedEntry.ratio : null;
  const cachedRatio = getCachedMediaRatio(primaryMediaKey);
  const mediaRatio = storedMediaRatio ?? cachedRatio ?? activeResolved ?? defaultRatio;

  useEffect(() => {
    setActiveIndex(0);
  }, [primaryMediaKey]);

  const handleResolvedDimensions = useCallback(
    (w: number, h: number) => {
      const clamped = clampMediaRatio(w, h, isVideo);
      if (clamped == null) return;
      if (primaryMediaKey) {
        setCachedMediaRatio(primaryMediaKey, clamped);
        setResolvedEntry((prev) =>
          prev && prev.key === primaryMediaKey && Math.abs(prev.ratio - clamped) <= 0.015
            ? prev
            : { key: primaryMediaKey, ratio: clamped }
        );
      }
      if (storedMediaRatio == null && listingId) {
        backfillListingMediaRatio(listingId, clamped);
      }
    },
    [primaryMediaKey, isVideo, storedMediaRatio, listingId]
  );

  const maxHeight = isVideo ? FEED_MAX_VIDEO_HEIGHT : FEED_MAX_PHOTO_HEIGHT;
  const imageHeight = Math.min(Math.round(containerWidth * mediaRatio), maxHeight);

  const handleCarouselScroll = (e: any) => {
    const offsetX = e.nativeEvent.contentOffset.x;
    const idx = Math.round(offsetX / (containerWidth || 1));
    if (idx !== activeIndex && idx >= 0 && idx < images.length) {
      setActiveIndex(idx);
    }
  };

  return (
    <View
      style={[
        styles.socialImageContainer,
        { width: containerWidth, height: imageHeight, overflow: 'hidden' },
      ]}
    >
      {videoUrl ? (
        <TouchableOpacity
          activeOpacity={0.93}
          onPress={onPress}
          style={{ width: containerWidth, height: imageHeight, overflow: 'hidden' }}
        >
          <StoryVideoLayer
            uri={videoUrl}
            posterUri={posterUri || images[0]}
            style={{ width: containerWidth, height: imageHeight }}
            contentFit="cover"
            surfaceType="textureView"
            paused={!isCardActive}
            muted={Boolean(isMuted) || Boolean(musicTrack?.previewUrl)}
            loop={true}
            onMediaDimensions={handleResolvedDimensions}
          />
          <TouchableOpacity
            style={styles.floatingSpeakerBtn}
            onPress={(e) => {
              e.stopPropagation?.();
              onToggleVideoMute?.();
            }}
            activeOpacity={0.8}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={isMuted ? 'volume-mute' : 'volume-high'}
              size={16}
              color="#FFFFFF"
            />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : (
        <>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled={true}
            directionalLockEnabled={true}
            onScroll={handleCarouselScroll}
            scrollEventThrottle={16}
            bounces={false}
            style={{ width: containerWidth, height: imageHeight }}
          >
            {images.map((imgUri, idx) => (
              <TouchableOpacity
                key={idx}
                activeOpacity={0.93}
                onPress={onPress}
                style={{ width: containerWidth, height: imageHeight }}
              >
                <SkeletonImage
                  source={{ uri: imgUri }}
                  style={styles.socialProductImage}
                  contentFit="cover"
                  onLoad={
                    idx === 0
                      ? (event) => {
                          const w = event?.source?.width;
                          const h = event?.source?.height;
                          if (w && h) handleResolvedDimensions(w, h);
                        }
                      : undefined
                  }
                />
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Top Right: Instagram-Style Counter (e.g. 1/3) */}
          {images.length > 1 && (
            <View style={styles.socialCardCounterBadge}>
              <Text style={styles.socialCardCounterText}>
                {activeIndex + 1}/{images.length}
              </Text>
            </View>
          )}

          {/* Bottom Right: Floating Speaker Button (Mute/Play matching Instagram) */}
          {musicTrack && listingId && (
            <TouchableOpacity
              style={[
                styles.floatingSpeakerBtn,
                isThisPlaying && styles.floatingSpeakerBtnPlaying,
              ]}
              onPress={(e) => {
                e.stopPropagation?.();
                onToggleSpeaker?.();
              }}
              activeOpacity={0.8}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons
                name={isThisPlaying ? 'volume-high' : 'volume-mute'}
                size={16}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          )}
        </>
      )}

      {/* Sold badge overlay */}
      {isSold && (
        <View style={styles.socialSoldBadge}>
          <Text style={styles.socialSoldBadgeText}>SOLD</Text>
        </View>
      )}
    </View>
  );
};

/**
 * Instagram-style two-zone feed header subtitle:
 * - Zone 1 (Dominant & Fixed when Boosted): "Sponsored" stays anchored on the left.
 * - Zone 2 (Shared Dynamic Slot): Shows Location statically, Music statically, or
 *   smoothly vertically rolls between Location (3s) <-> Music (5s) when both exist.
 */
const FeedSubtitleTicker: React.FC<{
  isBoosted: boolean;
  location?: string | null;
  musicTrack?: MusicTrack | null;
  colors: ThemeColors;
}> = React.memo(({ isBoosted, location, musicTrack, colors }) => {
  const hasLocation = Boolean(location && location.trim().length > 0);
  const hasMusic = Boolean(musicTrack);
  const shouldRotate = hasLocation && hasMusic;

  const [activeSlot, setActiveSlot] = useState<'location' | 'music'>('location');
  const translateY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!shouldRotate) {
      setActiveSlot(hasMusic ? 'music' : 'location');
      translateY.setValue(0);
      opacity.setValue(1);
      return;
    }

    let isMounted = true;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let current: 'location' | 'music' = 'location';

    const scheduleNext = () => {
      // Location stays active for 3s, Music stays active for 5s
      const dwellMs = current === 'location' ? 3000 : 5000;
      timerId = setTimeout(() => {
        if (!isMounted) return;
        Animated.parallel([
          Animated.timing(translateY, {
            toValue: -14,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0,
            duration: 200,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (!finished || !isMounted) return;
          current = current === 'location' ? 'music' : 'location';
          setActiveSlot(current);
          translateY.setValue(14);
          Animated.parallel([
            Animated.timing(translateY, {
              toValue: 0,
              duration: 280,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 1,
              duration: 240,
              useNativeDriver: true,
            }),
          ]).start(({ finished: inFinished }) => {
            if (inFinished && isMounted) {
              scheduleNext();
            }
          });
        });
      }, dwellMs);
    };

    scheduleNext();

    return () => {
      isMounted = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [shouldRotate, hasMusic, translateY, opacity]);

  if (!isBoosted && !hasLocation && !hasMusic) return null;

  const renderDynamicContent = () => {
    if (shouldRotate ? activeSlot === 'music' : hasMusic) {
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
          <Ionicons
            name="musical-notes"
            size={11}
            color={colors.textPrimary}
            style={{ marginRight: 3 }}
          />
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: colors.textPrimary,
              flexShrink: 1,
            }}
            numberOfLines={1}
          >
            {musicTrack?.artist} • {musicTrack?.title}
          </Text>
        </View>
      );
    }

    if (hasLocation) {
      return (
        <Text
          style={{
            fontSize: 12,
            color: colors.textSecondary,
            flexShrink: 1,
          }}
          numberOfLines={1}
        >
          {location}
        </Text>
      );
    }

    return null;
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1.5, minHeight: 16 }}>
      {isBoosted && (
        <>
          <Text
            style={{
              fontSize: 12,
              fontWeight: '700',
              color: colors.textPrimary,
              letterSpacing: 0.1,
              flexShrink: 0,
            }}
          >
            Sponsored
          </Text>
          {(hasLocation || hasMusic) && (
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: colors.textMuted,
                marginHorizontal: 5,
                flexShrink: 0,
              }}
            >
              ·
            </Text>
          )}
        </>
      )}

      {(hasLocation || hasMusic) && (
        <View style={{ flex: 1, height: 16, overflow: 'hidden', justifyContent: 'center' }}>
          <Animated.View
            style={{
              transform: [{ translateY }],
              opacity,
              flexDirection: 'row',
              alignItems: 'center',
            }}
          >
            {renderDynamicContent()}
          </Animated.View>
        </View>
      )}
    </View>
  );
});
FeedSubtitleTicker.displayName = 'FeedSubtitleTicker';

export const HomeFeedTab: React.FC<HomeFeedTabProps> = ({
  currentSeller,
  followedSellerIds,
  followedSellers,
  allSellers = [],
  forYouListings,
  followingListings,
  feedTab,
  setFeedTab,
  selectedStorySellerId,
  setSelectedStorySellerId,
  loading = false,
  refreshing,
  programmaticRefreshing = false,
  onRefresh,
  isPagerDragging = false,
  onScroll,
  onSelectFeedTab,
  onOpenSearch,
  onOpenProfile,
  onOpenListingDetail,
  onOpenSellerProfile,
  onToggleFollow,
  isListingBoostActive,
  onOpenPostModal,
  scrollTrigger = 0,
  onEndReached,
  loadingMore = false,
  isActive = true,
  userStories: externalUserStories,
  communityStoryGroups = [],
  isLoadingStories = false,
  onMarkStoryViewed,
  onPublishStory: externalOnPublishStory,
  onDeleteStory: externalOnDeleteStory,
  onOpenCreateStoryCamera,
  activeLiveStreams = [],
  onOpenLiveStream,
  matchedContacts = [],
  isContactsSynced = false,
  isSyncingContacts = false,
  onSyncContacts,
  renderInlineListingDetail,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const feedFlatListRef = useRef<any>(null);

  // Instagram-style Universal Feed Audio Controller
  const {
    trackId: playingTrackId,
    isPlaying,
    isMuted,
    toggleMute,
    toggleSpeakerForPost,
    setActivePost,
  } = useAudioPlayer();
  const [activeVisibleListingId, setActiveVisibleListingId] = useState<string | null>(null);

  // Set of seller IDs that were recently followed in this session, kept for 10s confirmation window
  const [justFollowedIds, setJustFollowedIds] = useState<string[]>([]);
  const followTimersRef = useRef<{ [sellerId: string]: any }>({});
  const [safetyListing, setSafetyListing] = useState<any | null>(null);
  const [hiddenListingIds, setHiddenListingIds] = useState<string[]>([]);
  const [feedFeedbackToast, setFeedFeedbackToast] = useState<{
    message: string;
    undoListingId?: string;
  } | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem('@nia_hidden_feed_posts_v1')
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setHiddenListingIds(parsed.map(String));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showFeedToast = useCallback((message: string, undoListingId?: string) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    setFeedFeedbackToast({ message, undoListingId });
    feedbackTimerRef.current = setTimeout(() => {
      setFeedFeedbackToast(null);
      feedbackTimerRef.current = null;
    }, 2800);
  }, []);

  const recordInterestSignal = useCallback(async (listing: any, delta: 1 | -1) => {
    const cat = String(listing?.category || '').trim();
    if (!cat) return;
    try {
      const raw = await AsyncStorage.getItem('@nia_feed_interest_signals_v1');
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      map[cat] = (Number(map[cat]) || 0) + delta;
      await AsyncStorage.setItem('@nia_feed_interest_signals_v1', JSON.stringify(map));
    } catch {}
  }, []);

  const handleMarkInterested = useCallback(
    (listing: any) => {
      setSafetyListing(null);
      void recordInterestSignal(listing, 1);
      showFeedToast("We'll show more posts like this");
    },
    [recordInterestSignal, showFeedToast]
  );

  const handleMarkNotInterested = useCallback(
    (listing: any) => {
      const targetId = listing?.id ? String(listing.id) : '';
      setSafetyListing(null);
      if (!targetId) return;
      void recordInterestSignal(listing, -1);
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setHiddenListingIds((prev) => {
        const next = prev.includes(targetId) ? prev : [...prev, targetId];
        AsyncStorage.setItem('@nia_hidden_feed_posts_v1', JSON.stringify(next)).catch(() => {});
        return next;
      });
      showFeedToast('Post hidden', targetId);
    },
    [recordInterestSignal, showFeedToast]
  );

  const handleUndoHideListing = useCallback((listingId: string) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedFeedbackToast(null);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setHiddenListingIds((prev) => {
      const next = prev.filter((id) => id !== listingId);
      AsyncStorage.setItem('@nia_hidden_feed_posts_v1', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const handleFollowPress = (sellerId: string, sellerName?: string) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onToggleFollow(sellerId, sellerName);

    const wasFollowing = followedSellerIds.includes(sellerId);
    if (!wasFollowing) {
      setJustFollowedIds((prev) => [...prev.filter((id) => id !== sellerId), sellerId]);

      if (followTimersRef.current[sellerId]) {
        clearTimeout(followTimersRef.current[sellerId]);
      }

      followTimersRef.current[sellerId] = setTimeout(() => {
        setJustFollowedIds((prev) => prev.filter((id) => id !== sellerId));
        delete followTimersRef.current[sellerId];
      }, 10000);
    } else {
      setJustFollowedIds((prev) => prev.filter((id) => id !== sellerId));
      if (followTimersRef.current[sellerId]) {
        clearTimeout(followTimersRef.current[sellerId]);
        delete followTimersRef.current[sellerId];
      }
    }
  };

  useEffect(() => {
    return () => {
      Object.values(followTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  // Dedicated Story Studio & Story Viewer State
  const [internalUserStories, setInternalUserStories] = useState<StoryItem[]>([]);
  const userStories = externalUserStories !== undefined ? externalUserStories : internalUserStories;
  const [viewerStories, setViewerStories] = useState<StoryItem[]>([]);
  const [viewerQueue, setViewerQueue] = useState<StoryGroup[]>([]);
  const [viewerGroupIndex, setViewerGroupIndex] = useState<number>(-1);
  const [viewerInitialIndex, setViewerInitialIndex] = useState(0);
  const [showStoryViewer, setShowStoryViewer] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const viewerQueueRef = useRef<StoryGroup[]>([]);
  viewerQueueRef.current = viewerQueue;
  const viewerGroupIndexRef = useRef<number>(-1);
  viewerGroupIndexRef.current = viewerGroupIndex;

  const mySellerListings = useMemo(() => {
    if (!currentSeller?.id) return [];
    return forYouListings.filter((item) => item.seller_id === currentSeller.id);
  }, [forYouListings, currentSeller?.id]);

  const handleSelectStoryGroup = useCallback((group: StoryGroup) => {
    if (!group.stories || group.stories.length === 0) return;
    triggerHaptic();
    const nonEmpty = communityStoryGroups.filter(
      (g) => Array.isArray(g.stories) && g.stories.length > 0
    );
    const clickedIdx = nonEmpty.findIndex(
      (g) => String(g.sellerId) === String(group.sellerId)
    );
    const snapshot = clickedIdx >= 0 ? nonEmpty : [group];
    const startIdx = clickedIdx >= 0 ? clickedIdx : 0;
    const firstGroupStories = snapshot[startIdx].stories;

    viewerQueueRef.current = snapshot;
    viewerGroupIndexRef.current = startIdx;
    setViewerQueue(snapshot);
    setViewerGroupIndex(startIdx);
    setSelectedStoryId(firstGroupStories[0].id);
    setViewerStories(firstGroupStories);
    setViewerInitialIndex(0);
    setShowStoryViewer(true);
  }, [communityStoryGroups]);

  const handleViewOwnStory = useCallback(() => {
    if (userStories.length === 0) return;
    triggerHaptic();
    viewerQueueRef.current = [];
    viewerGroupIndexRef.current = -1;
    setViewerQueue([]);
    setViewerGroupIndex(-1);
    setViewerStories(userStories);
    setViewerInitialIndex(0);
    setShowStoryViewer(true);
  }, [userStories]);

  const handleCloseStoryViewer = useCallback(() => {
    setShowStoryViewer(false);
    viewerQueueRef.current = [];
    viewerGroupIndexRef.current = -1;
    setViewerQueue([]);
    setViewerGroupIndex(-1);
  }, []);

  const handleNextStoryGroup = useCallback((): boolean => {
    const queue = viewerQueueRef.current;
    const idx = viewerGroupIndexRef.current;
    if (idx < 0 || queue.length === 0) return false;

    for (let nextIdx = idx + 1; nextIdx < queue.length; nextIdx++) {
      const nextGroup = queue[nextIdx];
      if (nextGroup?.stories && nextGroup.stories.length > 0) {
        viewerGroupIndexRef.current = nextIdx;
        setViewerGroupIndex(nextIdx);
        setViewerStories(nextGroup.stories);
        setViewerInitialIndex(0);
        setSelectedStoryId(nextGroup.stories[0].id);
        return true;
      }
    }
    return false;
  }, []);

  const handlePrevStoryGroup = useCallback((): boolean => {
    const queue = viewerQueueRef.current;
    const idx = viewerGroupIndexRef.current;
    if (idx <= 0 || queue.length === 0) return false;

    for (let prevIdx = idx - 1; prevIdx >= 0; prevIdx--) {
      const prevGroup = queue[prevIdx];
      if (prevGroup?.stories && prevGroup.stories.length > 0) {
        const lastIdx = Math.max(0, prevGroup.stories.length - 1);
        viewerGroupIndexRef.current = prevIdx;
        setViewerGroupIndex(prevIdx);
        setViewerStories(prevGroup.stories);
        setViewerInitialIndex(lastIdx);
        setSelectedStoryId(prevGroup.stories[lastIdx].id);
        return true;
      }
    }
    return false;
  }, []);

  // Prewarm first story of the upcoming user group while viewing current user's stories
  useEffect(() => {
    if (!showStoryViewer || viewerGroupIndex < 0) return;
    const nextStory = viewerQueue[viewerGroupIndex + 1]?.stories?.[0];
    if (!nextStory?.mediaUri) return;
    if (nextStory.mediaType === 'video' && !nextStory.isRepostCard) {
      prewarmVideo(nextStory.mediaUri);
      if (nextStory.thumbnailUrl) {
        Image.prefetch(nextStory.thumbnailUrl).catch(() => {});
      }
    } else {
      Image.prefetch(nextStory.mediaUri).catch(() => {});
    }
  }, [showStoryViewer, viewerGroupIndex, viewerQueue]);

  const handleOpenCreateStory = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onOpenCreateStoryCamera?.();
  }, [onOpenCreateStoryCamera]);

  const handlePublishStory = useCallback((newStory: StoryItem) => {
    if (externalOnPublishStory) {
      externalOnPublishStory(newStory);
    } else {
      setInternalUserStories((prev) => [newStory, ...prev]);
    }
  }, [externalOnPublishStory]);

  // Prewarm latest story (own + top 3 rings) on Home so opening stories is instant
  useEffect(() => {
    if (isActive === false) return;
    const candidates: StoryItem[] = [];
    if (userStories.length > 0 && userStories[0]) {
      candidates.push(userStories[0]);
    }
    for (let i = 0; i < Math.min(3, communityStoryGroups.length); i++) {
      const firstStory = communityStoryGroups[i]?.stories?.[0];
      if (firstStory) {
        candidates.push(firstStory);
      }
    }

    let videoWarmed = 0;
    for (const story of candidates) {
      if (!story?.mediaUri) continue;
      if (story.mediaType === 'video' && !story.isRepostCard) {
        if (videoWarmed < 1) {
          prewarmVideo(story.mediaUri);
          videoWarmed += 1;
        }
        if (story.thumbnailUrl) {
          Image.prefetch(story.thumbnailUrl).catch(() => {});
        }
      } else {
        Image.prefetch(story.mediaUri).catch(() => {});
      }
    }
  }, [isActive, userStories, communityStoryGroups]);

  const listHeaderComponent = useMemo(() => (
    <StoriesBar
      currentSeller={currentSeller}
      hasOwnStory={userStories.length > 0}
      storyGroups={communityStoryGroups}
      activeLiveStreams={activeLiveStreams}
      isLoadingStories={isLoadingStories}
      onSelectStoryGroup={handleSelectStoryGroup}
      onSelectLiveStream={(stream) => {
        triggerHaptic();
        onOpenLiveStream?.(stream);
      }}
      onViewOwnStory={handleViewOwnStory}
      onOpenCreateStory={handleOpenCreateStory}
    />
  ), [currentSeller, userStories.length, communityStoryGroups, activeLiveStreams, isLoadingStories, handleSelectStoryGroup, onOpenLiveStream, handleViewOwnStory, handleOpenCreateStory]);

  // In-Feed Suggested Profiles Carousel State
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState<string[]>([]);
  const [sessionFollowedInCarouselIds, setSessionFollowedInCarouselIds] = useState<string[]>([]);
  const [hideSuggestionsSection, setHideSuggestionsSection] = useState(false);
  const [dismissedContactSyncCard, setDismissedContactSyncCard] = useState(false);

  // Clear session-followed exceptions on pull-to-refresh so newly followed accounts drop out cleanly
  useEffect(() => {
    if (refreshing) {
      setSessionFollowedInCarouselIds([]);
    }
  }, [refreshing]);

  const handleDismissSuggestedSeller = useCallback((sellerId: string) => {
    setDismissedSuggestionIds((prev) => (prev.includes(sellerId) ? prev : [...prev, sellerId]));
  }, []);

  const handleDismissSuggestionsSection = useCallback(() => {
    setHideSuggestionsSection(true);
  }, []);

  const handleToggleFollowFromCarousel = useCallback(
    (sellerId: string, sellerName?: string) => {
      const isAlreadyFollowing = followedSellerIds.includes(sellerId);
      if (!isAlreadyFollowing) {
        setSessionFollowedInCarouselIds((prev) =>
          prev.includes(sellerId) ? prev : [...prev, sellerId]
        );
      }
      onToggleFollow(sellerId, sellerName);
    },
    [followedSellerIds, onToggleFollow]
  );

  const suggestedSellers = useMemo<SuggestedSellerItem[]>(() => {
    const map = new Map<string, SuggestedSellerItem>();
    const isEligible = (sid?: string) =>
      Boolean(sid) &&
      sid !== currentSeller?.id &&
      !dismissedSuggestionIds.includes(sid!) &&
      (!followedSellerIds.includes(sid!) || sessionFollowedInCarouselIds.includes(sid!));

    // 0. Prioritize matched contacts ("In your contacts") FIRST
    matchedContacts.forEach((c) => {
      if (isEligible(c?.id) && !map.has(c.id)) {
        map.set(c.id, {
          ...c,
          full_name: c.full_name || 'Nia Member',
          subtitle: 'In your contacts',
        });
      }
    });

    // 1. All real users directly from public.sellers (excluding already-followed accounts)
    allSellers.forEach((s) => {
      if (isEligible(s?.id) && !map.has(s.id)) {
        map.set(s.id, {
          ...s,
          full_name: s.full_name || 'Nia Member',
          subtitle: s.location || 'On Nia',
        });
      }
    });

    // 2. Also include any unfollowed sellers referenced on feed listings
    forYouListings.forEach((item) => {
      const s = item?.sellers;
      if (isEligible(s?.id) && !map.has(s.id)) {
        map.set(s.id, {
          ...s,
          full_name: s.full_name || 'Nia Member',
          subtitle: s.location || 'On Nia',
        });
      }
    });

    return Array.from(map.values()).slice(0, 15);
  }, [
    matchedContacts,
    allSellers,
    forYouListings,
    currentSeller?.id,
    dismissedSuggestionIds,
    followedSellerIds,
    sessionFollowedInCarouselIds,
  ]);

  // Polymorphic Feed Stream: injects "Suggested for you" after the 3rd post (auto-hides if 0 unfollowed left)
  const feedEntries = useMemo<FeedEntry[]>(() => {
    const visibleListings = forYouListings.filter(
      (item) => !hiddenListingIds.includes(String(item?.id))
    );
    const entries: FeedEntry[] = visibleListings.map((item, idx) => ({
      type: 'post',
      id: item?.id ? String(item.id) : `feed-post-${idx}`,
      data: item,
    }));

    if (!hideSuggestionsSection && suggestedSellers.length >= 1 && entries.length > 0) {
      const insertAt = Math.min(3, entries.length);
      entries.splice(insertAt, 0, {
        type: 'suggested_sellers',
        id: 'suggested-sellers-slot-1',
      });
    }

    return entries;
  }, [forYouListings, hiddenListingIds, hideSuggestionsSection, suggestedSellers.length]);

  const currentListings = forYouListings;
  const effectiveActiveId = activeVisibleListingId || (currentListings[0]?.id ? String(currentListings[0].id) : null);

  // Look-Ahead Image Prefetching & Dimension Pre-Measurement (Instagram Style):
  // Quietly prefetches the next 4 posts' cover images and resolves missing aspect ratios ahead of scroll.
  useEffect(() => {
    if (!effectiveActiveId || forYouListings.length === 0) return;
    const currentIdx = forYouListings.findIndex((it: any) => String(it.id) === String(effectiveActiveId));
    if (currentIdx === -1) return;

    const upcomingUris: string[] = [];
    for (let i = currentIdx + 1; i <= Math.min(currentIdx + 4, forYouListings.length - 1); i++) {
      const nextItem = forYouListings[i];
      if (i <= currentIdx + 2 && nextItem?.media_type === 'video' && nextItem?.video_url) {
        prewarmVideo(nextItem.video_url);
      }
      const cover =
        nextItem?.thumbnail_url ||
        (Array.isArray(nextItem?.images) && nextItem.images[0] ? nextItem.images[0] : nextItem?.image_url);
      if (cover && typeof cover === 'string' && cover.startsWith('http')) {
        upcomingUris.push(cover);
        const key = getListingPrimaryMediaKey(nextItem) || cover;
        const hasStored = getListingStoredMediaRatio(nextItem) != null;
        const hasCached = getCachedMediaRatio(key) !== undefined;
        if (!hasStored && !hasCached) {
          const nextIsVideo = Boolean(nextItem?.media_type === 'video' && nextItem?.video_url);
          RNImage.getSize(
            cover,
            (w, h) => {
              const clamped = clampMediaRatio(w, h, nextIsVideo);
              if (clamped != null) {
                setCachedMediaRatio(key, clamped);
                if (nextItem?.id) {
                  backfillListingMediaRatio(nextItem.id, clamped);
                }
              }
            },
            () => {}
          );
        }
      }
    }
    if (upcomingUris.length > 0) {
      Image.prefetch(upcomingUris, 'memory-disk').catch(() => {});
    }
  }, [effectiveActiveId, forYouListings]);

  const handleFeedScroll = (e: any) => {
    onScroll?.(e);
  };

  // Instagram-Standard Viewability configuration (60% threshold):
  // Audio strictly tracks the dominant post taking up >= 60% of the viewport.
  // Ignores non-post entries (like Suggested Sellers carousel) for zero audio glitches.
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 60,
    waitForInteraction: false,
  }).current;

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: FeedEntry; isViewable: boolean }> }) => {
      if (viewableItems && viewableItems.length > 0) {
        const dominantPostEntry = viewableItems.find((v) => v.item?.type === 'post')?.item;
        if (dominantPostEntry && dominantPostEntry.type === 'post' && dominantPostEntry.data?.id) {
          setActiveVisibleListingId(String(dominantPostEntry.data.id));
        }
      }
    }
  ).current;

  // Point 1 & 4: Active Viewed Post Audio Sync (Instagram Style):
  // Registers the active post with the global player. Never triggers multiple concurrent plays.
  useEffect(() => {
    if (isActive === false) {
      setActivePost(null);
      return;
    }

    // Let StoryViewerModal manage audio while open
    if (showStoryViewer) {
      return;
    }

    if (!effectiveActiveId) {
      setActivePost(null);
      return;
    }

    const activeListings = forYouListings;
    const activeItem = activeListings.find(
      (it: any) => String(it.id) === String(effectiveActiveId)
    );

    if (!activeItem) {
      setActivePost(null);
      return;
    }

    const track: MusicTrack | null =
      activeItem.music_track ||
      activeItem.attributes?.music_track ||
      (activeItem.music_url
        ? {
            id: String(activeItem.id),
            title: activeItem.music_title || 'Soundtrack',
            artist: activeItem.music_artist || 'Artist',
            previewUrl: activeItem.music_url,
            artwork: activeItem.music_cover || '',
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
  }, [effectiveActiveId, isActive, forYouListings, showStoryViewer]);

  // Point 2: Deterministic Post Speaker Toggle (Card-Aware)
  // Tapping the floating speaker icon toggles audio for that specific card directly.
  const handleToggleFeedSpeaker = useCallback(
    (item: any) => {
      triggerHaptic(Haptics.ImpactFeedbackStyle.Light);

      const track: MusicTrack | null =
        item.music_track ||
        item.attributes?.music_track ||
        (item.music_url
          ? {
              id: String(item.id),
              title: item.music_title || 'Soundtrack',
              artist: item.music_artist || 'Artist',
              previewUrl: item.music_url,
              artwork: item.music_cover || '',
              startTimeSec: item.music_start_time || 0,
            }
          : null);

      if (track?.previewUrl) {
        setActiveVisibleListingId(String(item.id));
        toggleSpeakerForPost({
          id: String(item.id),
          url: track.previewUrl,
          startTimeSec: track.startTimeSec || 0,
          title: track.title,
          artist: track.artist,
        });
      } else {
        toggleMute();
      }
    },
    [toggleSpeakerForPost, toggleMute]
  );

  const programmaticRefreshAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(programmaticRefreshAnim, {
      toValue: programmaticRefreshing ? 1 : 0,
      duration: 180,
      useNativeDriver: false,
    }).start();
  }, [programmaticRefreshing, programmaticRefreshAnim]);

  useEffect(() => {
    if (scrollTrigger && scrollTrigger > 0) {
      feedFlatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
  }, [scrollTrigger]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(style);
  };

  const formatLocation = (locStr: string | null | undefined) => {
    if (!locStr) return '';
    const parts = locStr
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]}, ${parts[1]}`;
    }
    return parts[0] || '';
  };

  const formatFeedPriceAmount = (raw: any): string => {
    if (raw === undefined || raw === null) return '0';
    const num =
      typeof raw === 'number'
        ? raw
        : parseInt(String(raw).replace(/[^0-9]/g, ''), 10);
    if (isNaN(num)) return '0';
    return num.toLocaleString('en-US');
  };

  const renderSocialFeedCard = (item: any) => {
    const seller = item.sellers || {
      id: item.seller_id,
      full_name: 'Nia Seller',
      avatar_url: null,
      is_verified: false,
      phone: '+255',
    };

    const isMyPost = seller.id === currentSeller?.id;
    const isFollowing = followedSellerIds.includes(seller.id);
    const isJustFollowed = justFollowedIds.includes(seller.id);
    const showFollowButton = !isMyPost && (!isFollowing || isJustFollowed);
    const sellerLocation = formatLocation(seller.location || item.location);

    const cardImages: string[] =
      Array.isArray(item.images) && item.images.length > 0
        ? item.images
        : item.image_url
        ? [item.image_url]
        : ['https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp'];

    const musicTrack: MusicTrack | null =
      item.music_track ||
      item.attributes?.music_track ||
      (item.music_url
        ? {
            id: `track_${item.id}`,
            title: item.music_title || 'Soundtrack',
            artist: item.music_artist || 'Artist',
            previewUrl: item.music_url,
            artwork: item.music_cover || cardImages[0],
          }
        : null);

    return (
      <View key={item.id} style={styles.socialCard}>
        {/* CARD HEADER: Top Left Seller Icon & Name | Top Right [Follow] Button */}
        <View style={styles.socialCardHeader}>
          <TouchableOpacity
            style={styles.socialCardSellerLeft}
            onPress={() => {
              triggerHaptic();
              onOpenSellerProfile?.(seller);
            }}
            activeOpacity={0.7}
          >
            {/* Seller Icon */}
            {seller.avatar_url ? (
              <Image source={{ uri: seller.avatar_url }} style={styles.socialCardSellerAvatar} />
            ) : (
              <DefaultUserAvatar size={40} />
            )}

            {/* Name next to it */}
            <View style={styles.socialCardSellerInfo}>
              <View style={styles.socialCardSellerNameRow}>
                <Text style={styles.socialCardSellerName} numberOfLines={1}>
                  {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
                </Text>
                {Boolean(seller.is_verified) && (
                  <Image
                    source={require('../../../assets/black-badge.png')}
                    style={styles.socialCardVerifiedBadge}
                    contentFit="contain"
                    tintColor={colors.logoTint}
                  />
                )}
              </View>

              {/* Two-zone Instagram subtitle: Dominant fixed "Sponsored" + vertical Location/Music ticker */}
              <FeedSubtitleTicker
                isBoosted={Boolean(isListingBoostActive(item))}
                location={sellerLocation}
                musicTrack={musicTrack}
                colors={colors}
              />
            </View>
          </TouchableOpacity>

          {/* Top Right: Follow Button + 3-dot Report/Block Menu */}
          <View style={styles.socialHeaderRightGroup}>
            {showFollowButton && (
              <TouchableOpacity
                style={[
                  styles.socialFollowBtn,
                  isFollowing && styles.socialFollowBtnActive,
                ]}
                onPress={() => handleFollowPress(seller.id, seller.full_name)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.socialFollowBtnText,
                    isFollowing && styles.socialFollowBtnTextActive,
                  ]}
                >
                  {isFollowing ? 'Following' : 'Follow'}
                </Text>
              </TouchableOpacity>
            )}
            {!isMyPost && (
              <TouchableOpacity
                style={styles.socialMoreBtn}
                onPress={() => {
                  triggerHaptic();
                  setSafetyListing(item);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                accessibilityLabel="Post options"
              >
                <View style={styles.staggeredMenuWrap}>
                  <View style={[styles.staggeredMenuBar, { width: 18 }]} />
                  <View style={[styles.staggeredMenuBar, { width: 11 }]} />
                  <View style={[styles.staggeredMenuBar, { width: 6 }]} />
                </View>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 2. FULL-BLEED POST IMAGE: Edge-to-edge Multi-Image Horizontal Slider */}
        {(() => {
          const isThisPlaying = Boolean(
            !isMuted &&
            isPlaying &&
            (String(item.id) === String(playingTrackId) || playingTrackId === `feed_${item.id}`)
          );
          return (
            <FeedCardImageCarousel
              images={cardImages}
              posterUri={item.thumbnail_url || cardImages[0]}
              videoUrl={item.media_type === 'video' && item.video_url ? item.video_url : null}
              isCardActive={
                isActive !== false &&
                !showStoryViewer &&
                String(effectiveActiveId) === String(item.id)
              }
              isMuted={isMuted}
              onToggleVideoMute={() => {
                if (musicTrack?.previewUrl) {
                  handleToggleFeedSpeaker(item);
                } else {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
                  toggleMute();
                }
              }}
              isBoosted={isListingBoostActive(item)}
              isSold={item.status === 'sold'}
              onPress={() => onOpenListingDetail(item)}
              musicTrack={musicTrack}
              listingId={item.id}
              storedMediaRatio={getListingStoredMediaRatio(item)}
              isThisPlaying={isThisPlaying}
              onToggleSpeaker={() => handleToggleFeedSpeaker(item)}
            />
          );
        })()}

        {/* 3. ULTRA-MINIMAL EDITORIAL FOOTER: 2-Line Title Left | Muted TZS + Bold Price Top-Right */}
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => onOpenListingDetail(item)}
          style={styles.socialCardDetails}
        >
          <View style={styles.socialEditorialRow}>
            <Text style={styles.socialProductName} numberOfLines={2}>
              {sanitizeListingTitle(item.title, 'Product Item')}
            </Text>
            <Text style={styles.socialProductPrice} numberOfLines={1}>
              <Text style={styles.socialProductCurrency}>TZS </Text>
              {formatFeedPriceAmount(item.price_tzs ?? item.price)}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  const renderEmptyList = () => (
    <View style={styles.emptyFeedBox}>
      <Ionicons name="storefront-outline" size={44} color="#94A3B8" />
      <Text style={styles.emptyFeedTitle}>No Listings Found</Text>
      <Text style={styles.emptyFeedSub}>
        Be the first merchant to post an ad in this category!
      </Text>
      <TouchableOpacity
        style={styles.emptyPostButton}
        onPress={() => {
          triggerHaptic();
          onOpenPostModal();
        }}
      >
        <Ionicons name="add" size={18} color={colors.primaryText} style={{ marginRight: 6 }} />
        <Text style={styles.emptyPostButtonText}>Post a Product</Text>
      </TouchableOpacity>
    </View>
  );

  if (loading && forYouListings.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <FeedSkeleton postCount={3} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* 1. TOP BAR: Top Left Nia Logo | Right Clean Search Icon */}
      <View style={styles.socialTopBar}>
        {/* Top Left: Clean Nia Logo Wordmark (Inverts to white in Dark Mode) */}
        <View style={styles.socialTopLogoContainer}>
          <Image
            source={require('../../../assets/nia-logo.png')}
            style={styles.socialTopLogo}
            contentFit="contain"
            tintColor={colors.logoTint}
          />
        </View>

        {/* Top Right: Clean Search Icon */}
        <TouchableOpacity
          style={styles.socialTopSearchBtn}
          onPress={() => {
            triggerHaptic();
            onOpenSearch();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="search" size={27} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {/* Programmatic Refresh Loader (for Home tab double-tap without fighting UIRefreshControl) */}
      <Animated.View
        pointerEvents="none"
        style={{
          height: programmaticRefreshAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 44],
          }),
          opacity: programmaticRefreshAnim,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          backgroundColor: colors.bg,
        }}
      >
        <ActivityIndicator size="small" color={colors.textPrimary} />
      </Animated.View>

      {/* 2. UNIFIED FEED: FlatList with Stories Tray Header & In-Feed Suggested Profiles */}
      <FlatList
        ref={feedFlatListRef}
        data={feedEntries}
        keyExtractor={(entry, index) => entry.id || `feed-entry-${index}`}
        renderItem={({ item: entry }) =>
          entry.type === 'suggested_sellers' ? (
            <SuggestedSellersCarousel
              sellers={suggestedSellers}
              followedSellerIds={followedSellerIds}
              onToggleFollow={handleToggleFollowFromCarousel}
              onOpenSellerProfile={onOpenSellerProfile}
              onDismissSeller={handleDismissSuggestedSeller}
              onDismissSection={handleDismissSuggestionsSection}
              showContactSyncCard={!isContactsSynced && !dismissedContactSyncCard && Boolean(onSyncContacts)}
              isSyncingContacts={isSyncingContacts}
              onSyncContacts={onSyncContacts}
              onDismissContactSyncCard={() => setDismissedContactSyncCard(true)}
            />
          ) : (
            renderSocialFeedCard(entry.data)
          )
        }
        ListHeaderComponent={listHeaderComponent}
        ListEmptyComponent={renderEmptyList}
        ListFooterComponent={
          loadingMore ? (
            <View style={{ paddingVertical: 20, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator size="small" color={colors.textPrimary} />
            </View>
          ) : undefined
        }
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
        showsVerticalScrollIndicator={false}
        scrollEnabled={!isPagerDragging}
        nestedScrollEnabled={true}
        onScroll={handleFeedScroll}
        scrollEventThrottle={16}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        initialNumToRender={3}
        maxToRenderPerBatch={4}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
      />

      {/* 3. FULL-SCREEN 9:16 STORY VIEWER */}
      <StoryViewerModal
        visible={showStoryViewer}
        stories={viewerStories}
        initialIndex={viewerInitialIndex}
        groupKey={
          viewerGroupIndex >= 0
            ? `group_${viewerGroupIndex}_${viewerQueue[viewerGroupIndex]?.sellerId || ''}`
            : 'own'
        }
        onNextGroup={handleNextStoryGroup}
        onPrevGroup={handlePrevStoryGroup}
        onClose={handleCloseStoryViewer}
        onOpenListing={onOpenListingDetail}
        onAddStory={handleOpenCreateStory}
        onStoryViewed={onMarkStoryViewed}
        currentSeller={currentSeller}
        sellerListings={mySellerListings}
        onOpenSellerProfile={onOpenSellerProfile}
        renderStackedProfile={(selected, onCloseProfile) => (
          <PublicProfileModal
            inline={true}
            visible={true}
            seller={selected}
            onClose={onCloseProfile}
            currentSeller={currentSeller}
            sellerListings={forYouListings.filter(
              (l) => String(l.seller_id || l.sellers?.id) === String(selected.id)
            )}
            allListings={forYouListings}
            allSellers={allSellers}
            isFollowing={followedSellerIds.includes(String(selected.id))}
            followedSellerIds={followedSellerIds}
            onToggleFollow={onToggleFollow}
            onOpenListingDetail={onOpenListingDetail}
            renderInlineListingDetail={renderInlineListingDetail}
          />
        )}
        onStoryCreated={(newStory) => {
          setViewerStories((prev) => [newStory, ...prev]);
          handlePublishStory(newStory);
        }}
        onStoryDeleted={(storyId) => {
          setViewerStories((prev) => prev.filter((s) => s.id !== storyId));
          if (externalOnDeleteStory) {
            externalOnDeleteStory(storyId);
          } else {
            setInternalUserStories((prev) => prev.filter((s) => s.id !== storyId));
          }
        }}
      />
      <PostOptionsSheet
        visible={Boolean(safetyListing)}
        onClose={() => setSafetyListing(null)}
        listing={safetyListing}
        currentSellerId={currentSeller?.id ? String(currentSeller.id) : null}
        onInterested={handleMarkInterested}
        onNotInterested={handleMarkNotInterested}
        onAboutSeller={(targetSeller) => {
          setSafetyListing(null);
          onOpenSellerProfile?.(targetSeller);
        }}
        onReported={() => setSafetyListing(null)}
      />

      {feedFeedbackToast && (
        <View
          style={[
            styles.feedToastPill,
            { bottom: Math.max(insets.bottom, 16) + 76 },
          ]}
        >
          <Text style={styles.feedToastText} numberOfLines={1}>
            {feedFeedbackToast.message}
          </Text>
          {Boolean(feedFeedbackToast.undoListingId) && (
            <TouchableOpacity
              onPress={() => handleUndoHideListing(feedFeedbackToast.undoListingId!)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.feedToastUndo}>Undo</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  socialTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 6,
    backgroundColor: colors.bg,
  },
  socialTopLogoContainer: {
    justifyContent: 'center',
    height: 34,
  },
  socialTopLogo: {
    width: 80,
    height: 30,
  },
  topTabsCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTabTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textMuted,
  },
  topTabTitleActive: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  topTabDivider: {
    fontSize: 14,
    fontWeight: '400',
    color: colors.border,
    marginHorizontal: 10,
  },
  socialTopSearchBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialHeaderRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  socialMoreBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storiesContainer: {
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
    marginBottom: 6,
    position: 'relative',
    height: 110,
    backgroundColor: colors.bg,
  },
  stickyYourStoryContainer: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 10,
    width: 90,
    backgroundColor: colors.bg,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 10,
  },
  stickyEdgeGlow: {
    position: 'absolute',
    right: 0,
    top: 4,
    bottom: 4,
    width: 1,
    backgroundColor: colors.borderSubtle,
  },
  storiesScrollContent: {
    paddingLeft: 100,
    paddingRight: 14,
    gap: 16,
    alignItems: 'center',
  },
  storyItem: {
    alignItems: 'center',
    width: 74,
  },
  storyYourAvatarContainer: {
    width: 70,
    height: 70,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAddBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 23,
    height: 23,
    borderRadius: 11.5,
    backgroundColor: colors.primaryBg,
    borderWidth: 2,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarRing: {
    width: 70,
    height: 70,
    borderRadius: 35,
    padding: 3,
    borderWidth: 2,
    borderColor: colors.outlineStroke,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  storyAvatarRingInactive: {
    borderColor: 'transparent',
  },
  liveStoryAvatarRing: {
    borderWidth: 2.5,
    borderColor: '#EF4444',
  },
  liveStoryBadge: {
    position: 'absolute',
    bottom: -2,
    alignSelf: 'center',
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.bg,
  },
  liveStoryBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  storyAvatarClip: {
    width: 60,
    height: 60,
    borderRadius: 30,
    overflow: 'hidden',
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.iconBg,
  },
  storyAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 32,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarText: {
    fontSize: 21,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  storySellerName: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 6,
    textAlign: 'center',
  },
  storySellerNameActive: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  storyActiveFilterBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    marginBottom: 14,
  },
  storyActiveFilterText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  socialFeedCardsList: {
    gap: 16,
  },
  socialCard: {
    backgroundColor: colors.bg,
    width: '100%',
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  socialCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
  },
  socialCardSellerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  socialCardSellerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.iconBg,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  socialCardSellerAvatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  socialCardSellerAvatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  socialCardSellerInfo: {
    marginLeft: 10,
    flex: 1,
  },
  socialCardSellerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  socialCardVerifiedBadge: {
    width: 15,
    height: 15,
    marginLeft: 4,
  },
  socialCardSellerName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  sellerAdText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 2,
    letterSpacing: 0.5,
  },
  socialCardSellerSubText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  socialFollowBtn: {
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 20,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialFollowBtnActive: {
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  socialFollowBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primaryText,
  },
  socialFollowBtnTextActive: {
    color: colors.textPrimary,
  },
  socialCardDetails: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 16,
  },
  socialEditorialRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  socialProductName: {
    ...POST_TYPOGRAPHY.feedTitle,
    color: colors.textPrimary,
    flex: 1,
  },
  socialProductPrice: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    lineHeight: 21,
    color: colors.textPrimary,
    flexShrink: 0,
  },
  socialProductCurrency: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  staggeredMenuWrap: {
    width: 18,
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 3.5,
  },
  staggeredMenuBar: {
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.textPrimary,
  },
  socialImageContainer: {
    width: SCREEN_WIDTH,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialProductImage: {
    width: '100%',
    height: '100%',
  },
  socialBoostedBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 3,
  },
  socialBoostedBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EAB308',
    letterSpacing: 0.5,
  },
  socialSoldBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  socialSoldBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  socialCardCounterBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  socialCardCounterText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  sellerMusicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    maxWidth: SCREEN_WIDTH - 180,
  },
  sellerMusicText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  floatingSpeakerBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 15,
  },
  floatingSpeakerBtnPlaying: {
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
  },
  socialCardSoundWrap: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    zIndex: 15,
  },
  emptyFeedBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 10,
  },
  emptyFeedTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 12,
  },
  emptyFeedSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 16,
    lineHeight: 18,
  },
  emptyPostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  emptyPostButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },
  feedToastPill: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.heroCardBg,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 10,
    zIndex: 50,
  },
  feedToastText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.heroCardText,
  },
  feedToastUndo: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#60A5FA',
  },
});
