import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  Animated,
  Dimensions,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { MusicTrack } from '../../lib/media/musicService';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { fetchStoryViewers, deleteStoryById, StoryViewerProfile } from '../../lib/media/storyService';
import { PostFlowModal } from '../listings/PostFlowModal';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { StoryVideoLayer } from './StoryVideoLayer';
import { StoryOverlayCanvas, StoryOverlayItem } from './StoryOverlayCanvas';
import { SafetyActionsSheet } from '../common/SafetyActionsSheet';
import { getPooledVideoState, prewarmVideo } from '../../lib/media/videoPlayerPool';
import { VoiceCallModalPortal } from '../../lib/calls/voiceCallContext';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const DEFAULT_PHOTO_DURATION_MS = 5000;
const DEFAULT_MUSIC_STORY_DURATION_MS = 15000;
const DEFAULT_VIDEO_STORY_MAX_DURATION_MS = 30000;

export interface StoryItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatar?: string | null;
  sellerPhone?: string | null;
  mediaUri: string;
  thumbnailUrl?: string | null;
  mediaType?: 'image' | 'video';
  caption?: string;
  overlays?: StoryOverlayItem[];
  musicTrack?: MusicTrack | null;
  linkedListing?: any | null;
  isRepostCard?: boolean;
  repostStyle?: 'framed' | 'minimal';
  createdAt: string;
  viewsCount?: number;
  isOwnStory?: boolean;
}

interface StoryViewerModalProps {
  visible: boolean;
  stories: StoryItem[];
  initialIndex: number;
  onClose: () => void;
  onOpenListing?: (listing: any) => void;
  onAddStory?: () => void;
  onStoryViewed?: (storyId: string) => void;
  currentSeller?: any;
  sellerListings?: any[];
  onStoryCreated?: (story: StoryItem) => void;
  onStoryDeleted?: (storyId: string) => void;
  onOpenSellerProfile?: (seller: any) => void;
  renderStackedProfile?: (seller: any, onCloseProfile: () => void) => React.ReactNode;
  groupKey?: string | number;
  onNextGroup?: () => boolean;
  onPrevGroup?: () => boolean;
}

const formatTimeAgo = (dateStr: string) => {
  if (!dateStr) return 'Just now';
  try {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  } catch {
    return 'Just now';
  }
};

const formatTzs = (amount: number | string | undefined | null) => {
  if (amount === undefined || amount === null) return '0 TZS';
  const num = typeof amount === 'string' ? parseFloat(amount.replace(/[^0-9.]/g, '')) : amount;
  if (isNaN(num)) return '0 TZS';
  return `${num.toLocaleString('en-US')} TZS`;
};

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  visible,
  stories,
  initialIndex,
  onClose,
  onOpenListing,
  onAddStory,
  onStoryViewed,
  currentSeller,
  sellerListings = [],
  onStoryCreated,
  onStoryDeleted,
  onOpenSellerProfile,
  renderStackedProfile,
  groupKey,
  onNextGroup,
  onPrevGroup,
}) => {
  const insets = useSafeAreaInsets();
  const { setActivePost, isMuted, toggleMute } = useAudioPlayer();

  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [isPaused, setIsPaused] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [viewersList, setViewersList] = useState<StoryViewerProfile[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [showInlineAddStory, setShowInlineAddStory] = useState(false);
  const [stackedViewerProfile, setStackedViewerProfile] = useState<any | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingStory, setIsDeletingStory] = useState(false);
  const [showSafetySheet, setShowSafetySheet] = useState(false);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);
  const [isVideoBuffering, setIsVideoBuffering] = useState(false);

  const videoPaused =
    isPaused ||
    showViewersSheet ||
    showInlineAddStory ||
    showDeleteConfirm ||
    showSafetySheet ||
    Boolean(stackedViewerProfile);
  const timerPaused = videoPaused || isVideoBuffering;

  const progressAnim = useRef(new Animated.Value(0)).current;
  const remainingFractionRef = useRef(1);
  const currentAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const activeStoryRunKeyRef = useRef<string>('');
  const lastViewedStoryIdRef = useRef<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onStoryViewedRef = useRef(onStoryViewed);
  onStoryViewedRef.current = onStoryViewed;
  const onNextGroupRef = useRef(onNextGroup);
  onNextGroupRef.current = onNextGroup;
  const onPrevGroupRef = useRef(onPrevGroup);
  onPrevGroupRef.current = onPrevGroup;

  const activeStory = stories[currentIndex] || null;
  const storyRunKey = `${currentIndex}:${activeStory?.id ?? ''}:${restartKey}`;

  // Instagram-standard duration: 5s for plain photos, exact duration (up to 30s) for video stories, or clipDurationSec for music stories
  const activeDurationMs =
    activeStory?.mediaType === 'video' && !activeStory?.isRepostCard
      ? videoDurationMs
        ? Math.min(DEFAULT_VIDEO_STORY_MAX_DURATION_MS, Math.max(2000, videoDurationMs))
        : DEFAULT_VIDEO_STORY_MAX_DURATION_MS
      : activeStory?.musicTrack?.previewUrl
        ? Math.min(
            30000,
            Math.max(
              DEFAULT_PHOTO_DURATION_MS,
              Number(activeStory.musicTrack.clipDurationSec || 15) * 1000 || DEFAULT_MUSIC_STORY_DURATION_MS
            )
          )
        : DEFAULT_PHOTO_DURATION_MS;

  useEffect(() => {
    if (visible) {
      const safeIndex = Math.max(0, Math.min(initialIndex, Math.max(0, stories.length - 1)));
      setCurrentIndex(safeIndex);
      setIsPaused(false);
      setRestartKey((k) => k + 1);
      setShowViewersSheet(false);
      setShowInlineAddStory(false);
      setStackedViewerProfile(null);
      lastViewedStoryIdRef.current = null;
    }
  }, [visible, groupKey, initialIndex, stories.length]);

  const handleOpenViewersSheet = async () => {
    if (!activeStory?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowViewersSheet(true);
    setLoadingViewers(true);
    try {
      const list = await fetchStoryViewers(activeStory.id);
      setViewersList(list);
    } finally {
      setLoadingViewers(false);
    }
  };

  const handleConfirmDeleteStory = async () => {
    if (!activeStory?.id || !currentSeller?.id || isDeletingStory) return;
    setIsDeletingStory(true);
    try {
      const ok = await deleteStoryById(activeStory.id, currentSeller.id);
      setShowDeleteConfirm(false);
      setShowViewersSheet(false);
      if (ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onStoryDeleted?.(activeStory.id);
        if (stories.length <= 1) {
          onClose();
        } else if (currentIndex >= stories.length - 1) {
          setCurrentIndex(Math.max(0, stories.length - 2));
        }
      } else {
        Alert.alert('Delete Failed', 'Could not delete story. Please try again.');
      }
    } finally {
      setIsDeletingStory(false);
    }
  };

  const handleOpenAuthorProfile = () => {
    if (!activeStory) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (activeStory.isOwnStory) {
      onClose();
      if (onOpenSellerProfile && currentSeller) {
        setTimeout(() => {
          onOpenSellerProfile(currentSeller);
        }, 100);
      }
      return;
    }

    const baseSeller =
      activeStory.linkedListing?.sellers &&
      typeof activeStory.linkedListing.sellers === 'object'
        ? activeStory.linkedListing.sellers
        : {};
    const targetSeller = {
      ...baseSeller,
      id: activeStory.sellerId,
      full_name: sanitizeDisplayName(activeStory.sellerName, 'Nia Seller'),
      avatar_url: activeStory.sellerAvatar || baseSeller.avatar_url || null,
      phone: activeStory.sellerPhone || baseSeller.phone || null,
    };

    if (renderStackedProfile) {
      setStackedViewerProfile(targetSeller);
    } else if (onOpenSellerProfile) {
      onClose();
      setTimeout(() => {
        onOpenSellerProfile(targetSeller);
      }, 100);
    }
  };

  const handleNext = useCallback(() => {
    if (currentIndex < stories.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      const moved = onNextGroupRef.current?.();
      if (!moved) {
        onCloseRef.current();
      }
    }
  }, [currentIndex, stories.length]);

  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    } else {
      const moved = onPrevGroupRef.current?.();
      if (!moved) {
        // Cleanly restart Story #1 timer & animation from 0%
        setRestartKey((k) => k + 1);
      }
    }
  }, [currentIndex]);

  // Effect 1: Story-change / replay reset + Live View Tracking
  useEffect(() => {
    if (!visible || !activeStory) return;

    activeStoryRunKeyRef.current = storyRunKey;
    const isVideoStory = Boolean(activeStory.mediaType === 'video' && !activeStory.isRepostCard);
    if (isVideoStory) {
      const pooled = getPooledVideoState(activeStory.mediaUri);
      setVideoDurationMs(pooled.durationMs);
      setIsVideoBuffering(!pooled.isReady);
    } else {
      setVideoDurationMs(null);
      setIsVideoBuffering(false);
    }

    currentAnimationRef.current?.stop();
    progressAnim.setValue(0);
    remainingFractionRef.current = 1;

    if (!activeStory.isOwnStory && activeStory.id && lastViewedStoryIdRef.current !== activeStory.id) {
      lastViewedStoryIdRef.current = activeStory.id;
      onStoryViewedRef.current?.(activeStory.id);
    }
  }, [visible, storyRunKey]);

  // Effect 2: Unified play/pause progress animation (buffers & long-presses resume cleanly)
  useEffect(() => {
    if (!visible || !activeStory) return;

    if (timerPaused) {
      currentAnimationRef.current?.stop();
      progressAnim.stopAnimation((val) => {
        remainingFractionRef.current = Math.max(0.02, 1 - val);
      });
      return;
    }

    currentAnimationRef.current?.stop();
    const anim = Animated.timing(progressAnim, {
      toValue: 1,
      duration: Math.max(250, activeDurationMs * remainingFractionRef.current),
      useNativeDriver: false,
    });
    currentAnimationRef.current = anim;

    anim.start(({ finished }) => {
      if (finished) {
        handleNextRef.current();
      }
    });

    return () => {
      anim.stop();
      if (activeStoryRunKeyRef.current === storyRunKey) {
        progressAnim.stopAnimation((val) => {
          remainingFractionRef.current = Math.max(0.02, 1 - val);
        });
      }
    };
  }, [visible, storyRunKey, timerPaused, activeDurationMs, progressAnim]);

  // Story Music Audio Sync (restarts cleanly from startTimeSec on replay)
  useEffect(() => {
    if (!visible || !activeStory) {
      setActivePost(null);
      return;
    }

    if (activeStory.musicTrack?.previewUrl && !timerPaused) {
      setActivePost({
        id: `story_${activeStory.id}_${restartKey}`,
        url: activeStory.musicTrack.previewUrl,
        startTimeSec: activeStory.musicTrack.startTimeSec || 0,
        title: activeStory.musicTrack.title,
        artist: activeStory.musicTrack.artist,
      });
    } else {
      setActivePost(null);
    }

    return () => {
      if (!visible) {
        setActivePost(null);
      }
    };
  }, [visible, activeStory?.id, restartKey, timerPaused, setActivePost]);

  useEffect(() => {
    return () => {
      setActivePost(null);
    };
  }, [setActivePost]);

  // Lookahead prewarming for the next story in the group so advancing is instant
  useEffect(() => {
    if (!visible) return;
    const nextStory = stories[currentIndex + 1];
    if (!nextStory?.mediaUri) return;

    if (nextStory.mediaType === 'video' && !nextStory.isRepostCard) {
      prewarmVideo(nextStory.mediaUri);
      if (nextStory.thumbnailUrl) {
        Image.prefetch(nextStory.thumbnailUrl).catch(() => {});
      }
    } else {
      Image.prefetch(nextStory.mediaUri).catch(() => {});
    }
  }, [visible, currentIndex, stories]);

  if (!visible || !activeStory) return null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (stackedViewerProfile) {
          setStackedViewerProfile(null);
        } else if (showViewersSheet) {
          setShowViewersSheet(false);
        } else if (showInlineAddStory) {
          setShowInlineAddStory(false);
        } else {
          onClose();
        }
      }}
    >
      <StatusBar style="light" />
      <View style={styles.root}>
        {/* Full-screen Story Video or Image (or Blurred Ambient Canvas for Reposted Listing Cards) */}
        {activeStory.mediaType === 'video' && !activeStory.isRepostCard ? (
          <StoryVideoLayer
            key={activeStory.id}
            uri={activeStory.mediaUri}
            posterUri={activeStory.thumbnailUrl}
            style={styles.storyMedia}
            paused={videoPaused}
            muted={Boolean(activeStory.musicTrack?.previewUrl) || isMuted}
            loop={false}
            restartKey={restartKey}
            resetToStartOnMount={true}
            onDurationResolved={setVideoDurationMs}
            onBufferingChange={setIsVideoBuffering}
            onEnded={() => handleNextRef.current()}
          />
        ) : (
          <Image
            source={{ uri: activeStory.mediaUri }}
            style={styles.storyMedia}
            contentFit="cover"
            blurRadius={activeStory.isRepostCard ? 35 : 0}
            transition={120}
          />
        )}
        {activeStory.isRepostCard && <View style={styles.repostAmbientScrim} pointerEvents="none" />}

        {/* Top & Bottom Gradients */}
        <LinearGradient
          colors={['rgba(0,0,0,0.68)', 'transparent']}
          style={[styles.topGradient, { height: Math.max(insets.top, 44) + 90 }]}
          pointerEvents="none"
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.8)']}
          style={[styles.bottomGradient, { height: Math.max(insets.bottom, 24) + 170 }]}
          pointerEvents="none"
        />

        {/* Tap Zones (Left 30% = Prev, Right 70% = Next, Hold = Pause) */}
        <View style={styles.touchLayer}>
          <Pressable
            style={styles.leftTapZone}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              handlePrev();
            }}
            onLongPress={() => setIsPaused(true)}
            onPressOut={() => setIsPaused(false)}
          />
          <Pressable
            style={styles.rightTapZone}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              handleNext();
            }}
            onLongPress={() => setIsPaused(true)}
            onPressOut={() => setIsPaused(false)}
          />
        </View>

        {/* INSTAGRAM-STYLE INTERACTIVE REPOSTED LISTING CARD (Clickable -> Opens Post Page) */}
        {activeStory.isRepostCard && activeStory.linkedListing && (() => {
          const post = activeStory.linkedListing;
          const postOwner = post.sellers || {};
          const ownerName = postOwner.full_name || post.seller_name || activeStory.sellerName || 'Nia Seller';
          const ownerAvatar = postOwner.avatar_url || null;
          const ownerVerified = Boolean(postOwner.is_verified);
          const ownerHandle = '@' + ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '');
          const isFramed = activeStory.repostStyle !== 'minimal';

          return (
            <View style={styles.repostCardCenterWrap} pointerEvents="box-none">
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onClose();
                  onOpenListing?.(post);
                }}
              >
                {isFramed ? (
                  <View style={styles.repostFramedCard}>
                    {/* Top White Boundary: Original Owner Identity */}
                    <View style={styles.repostCardHeader}>
                      {ownerAvatar ? (
                        <Image source={{ uri: ownerAvatar }} style={styles.repostOwnerAvatar} contentFit="cover" />
                      ) : (
                        <DefaultUserAvatar size={24} color="#0F172A" backgroundColor="#F1F5F9" style={{ marginRight: 7 }} />
                      )}
                      <Text style={styles.repostOwnerName} numberOfLines={1}>
                        {ownerName}
                      </Text>
                      {ownerVerified && (
                        <Image
                          source={require('../../assets/black-badge.png')}
                          style={styles.repostVerifiedBadge}
                          contentFit="contain"
                        />
                      )}
                    </View>

                    {/* Center Listing Photo */}
                    <Image
                      source={{ uri: activeStory.mediaUri }}
                      style={styles.repostCardImage}
                      contentFit="cover"
                    />

                    {/* Bottom White Boundary: Owner + Title & Price */}
                    <View style={styles.repostCardFooter}>
                      <Text style={styles.repostCardCaption} numberOfLines={2}>
                        <Text style={styles.repostCardCaptionOwner}>{ownerName}  </Text>
                        {post.title || 'Listing'} · {formatTzs(post.price_tzs || post.price)}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <View style={styles.repostMinimalWrap}>
                    <Image
                      source={{ uri: activeStory.mediaUri }}
                      style={styles.repostMinimalImage}
                      contentFit="cover"
                    />
                    <Text style={styles.repostMinimalHandle} numberOfLines={1}>
                      {ownerHandle}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          );
        })()}

        {/* RENDER DRAGGABLE STYLED TEXT & MOTION STICKERS FOR AUDIENCE */}
        <StoryOverlayCanvas
          overlays={activeStory.overlays || []}
          editable={false}
          paused={timerPaused}
        />

        {/* TOP HEADER: Progress Bars + Seller Info + Close */}
        <View style={[styles.headerContainer, { top: Math.max(insets.top, 42) }]}>
          <View style={styles.progressRow}>
            {stories.map((st, idx) => (
              <View key={st.id} style={styles.progressTrack}>
                {idx < currentIndex ? (
                  <View style={[styles.progressFill, { width: '100%' }]} />
                ) : idx > currentIndex ? (
                  <View style={[styles.progressFill, { width: '0%' }]} />
                ) : (
                  <Animated.View
                    key={`active-${st.id}-${restartKey}`}
                    style={[
                      styles.progressFill,
                      {
                        width: progressAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0%', '100%'],
                        }),
                      },
                    ]}
                  />
                )}
              </View>
            ))}
          </View>

          <View style={styles.sellerHeaderRow}>
            <TouchableOpacity
              style={styles.sellerLeft}
              activeOpacity={0.78}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 12 }}
              disabled={!renderStackedProfile && !onOpenSellerProfile && !activeStory.isOwnStory}
              onPress={handleOpenAuthorProfile}
            >
              {activeStory.sellerAvatar ? (
                <Image
                  source={{ uri: activeStory.sellerAvatar }}
                  style={styles.sellerAvatar}
                  contentFit="cover"
                />
              ) : (
                <DefaultUserAvatar
                  size={34}
                  color="#FFFFFF"
                  backgroundColor="rgba(255,255,255,0.2)"
                  style={{ marginRight: 10 }}
                />
              )}
              <View style={{ flex: 1 }}>
                <View style={styles.sellerNameLine}>
                  <Text style={styles.sellerName} numberOfLines={1}>
                    {activeStory.isOwnStory
                      ? 'Your story'
                      : sanitizeDisplayName(activeStory.sellerName, 'Nia Seller')}
                  </Text>
                  <Text style={styles.timeText}>{formatTimeAgo(activeStory.createdAt)}</Text>
                </View>
                {activeStory.musicTrack && (
                  <View style={styles.musicRow}>
                    <Ionicons name="musical-notes" size={11} color="#FFFFFF" />
                    <Text style={styles.musicText} numberOfLines={1}>
                      {activeStory.musicTrack.title} · {activeStory.musicTrack.artist}
                    </Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>

            <View style={styles.headerRightActions}>
              {(activeStory.musicTrack || activeStory.mediaType === 'video') && (
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    toggleMute();
                  }}
                >
                  <Ionicons
                    name={isMuted ? 'volume-mute' : 'volume-high'}
                    size={20}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>
              )}
              {!activeStory.isOwnStory && (
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  accessibilityLabel="Story safety options"
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setShowSafetySheet(true);
                  }}
                >
                  <Ionicons name="ellipsis-horizontal" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.headerIconBtn}
                accessibilityLabel="Close story"
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onClose();
                }}
              >
                <Ionicons name="close" size={26} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* BOTTOM OVERLAY: Caption + Linked Product CTA + Owner Controls */}
        <View style={[styles.bottomOverlay, { paddingBottom: Math.max(insets.bottom, 22) }]}>
          {Boolean(activeStory.caption) &&
            !(activeStory.overlays && activeStory.overlays.some((o) => o.kind === 'text')) && (
              <View style={styles.captionBox}>
                <Text style={styles.captionText}>{activeStory.caption}</Text>
              </View>
            )}

          {activeStory.linkedListing && !activeStory.isRepostCard && (
            <TouchableOpacity
              style={styles.productCtaCard}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onClose();
                onOpenListing?.(activeStory.linkedListing);
              }}
              activeOpacity={0.9}
            >
              <Image
                source={{
                  uri:
                    Array.isArray(activeStory.linkedListing.images) &&
                    activeStory.linkedListing.images[0]
                      ? activeStory.linkedListing.images[0]
                      : activeStory.linkedListing.image_url,
                }}
                style={styles.productCtaThumb}
                contentFit="cover"
              />
              <View style={styles.productCtaInfo}>
                <Text style={styles.productCtaTitle} numberOfLines={1}>
                  {sanitizeListingTitle(activeStory.linkedListing.title, 'View Item')}
                </Text>
                <Text style={styles.productCtaPrice}>
                  {formatTzs(activeStory.linkedListing.price_tzs || activeStory.linkedListing.price)}
                </Text>
              </View>
              <View style={styles.productCtaPill}>
                <Text style={styles.productCtaPillText}>View</Text>
                <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
          )}

          {activeStory.isOwnStory && (
            <View style={styles.ownerFooterRow}>
              <TouchableOpacity
                style={styles.ownerViewsPill}
                onPress={handleOpenViewersSheet}
                activeOpacity={0.82}
              >
                <Ionicons name="eye-outline" size={16} color="#FFFFFF" />
                <Text style={styles.ownerViewsText}>{activeStory.viewsCount || 0} views</Text>
                <Ionicons name="chevron-up" size={14} color="rgba(255,255,255,0.8)" />
              </TouchableOpacity>

              {(onAddStory || currentSeller) && (
                <TouchableOpacity
                  style={styles.ownerAddBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    if (currentSeller) {
                      // Layer camera story flow directly ON TOP — zero cut-off
                      setShowInlineAddStory(true);
                    } else {
                      onClose();
                      setTimeout(() => onAddStory?.(), 120);
                    }
                  }}
                  activeOpacity={0.85}
                >
                  <Ionicons name="add" size={17} color="#0F172A" />
                  <Text style={styles.ownerAddBtnText}>Add Story</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* SEEN BY VIEWERS SLIDE-UP SHEET (Pauses story cleanly & resumes on close) */}
        {showViewersSheet && (
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: 'rgba(0,0,0,0.58)',
                justifyContent: 'flex-end',
                zIndex: 300,
                elevation: 300,
              },
            ]}
          >
            <TouchableOpacity
              style={{ flex: 1 }}
              activeOpacity={1}
              onPress={() => setShowViewersSheet(false)}
            />
            <View
              style={{
                backgroundColor: '#111111',
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                maxHeight: '65%',
                paddingTop: 10,
                paddingBottom: Math.max(insets.bottom, 20),
                borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: 'rgba(255,255,255,0.14)',
              }}
            >
              <View style={{ alignItems: 'center', marginBottom: 10 }}>
                <View
                  style={{
                    width: 38,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: 'rgba(255,255,255,0.28)',
                  }}
                />
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 18,
                  paddingBottom: 14,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: 'rgba(255,255,255,0.12)',
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="eye-outline" size={18} color="#FFFFFF" />
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#FFFFFF' }}>
                    Seen by · {Math.max(viewersList.length, activeStory.viewsCount || 0)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      setShowDeleteConfirm(true);
                    }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityLabel="Delete story"
                  >
                    <Ionicons name="trash-outline" size={20} color="#EF4444" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setShowViewersSheet(false);
                    }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons name="close" size={22} color="rgba(255,255,255,0.75)" />
                  </TouchableOpacity>
                </View>
              </View>

              {loadingViewers ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                </View>
              ) : viewersList.length === 0 ? (
                <View style={{ paddingVertical: 42, paddingHorizontal: 24, alignItems: 'center' }}>
                  <Ionicons name="eye-off-outline" size={32} color="rgba(255,255,255,0.4)" style={{ marginBottom: 10 }} />
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#FFFFFF', marginBottom: 4 }}>
                    No views yet
                  </Text>
                  <Text style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', textAlign: 'center', lineHeight: 19 }}>
                    People who watch your story will appear here in real time.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 }}
                >
                  {viewersList.map((viewer) => (
                    <TouchableOpacity
                      key={`${viewer.viewerId}-${viewer.viewedAt}`}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingVertical: 10,
                      }}
                      activeOpacity={0.75}
                      disabled={!renderStackedProfile && !onOpenSellerProfile}
                      onPress={() => {
                        if (!renderStackedProfile && !onOpenSellerProfile) return;
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        const targetSeller = viewer.seller || {
                          id: viewer.viewerId,
                          full_name: viewer.fullName,
                          avatar_url: viewer.avatarUrl,
                          is_verified: viewer.isVerified,
                          location: viewer.location,
                        };
                        if (renderStackedProfile) {
                          setStackedViewerProfile(targetSeller);
                        } else if (onOpenSellerProfile) {
                          setShowViewersSheet(false);
                          onClose();
                          setTimeout(() => {
                            onOpenSellerProfile(targetSeller);
                          }, 120);
                        }
                      }}
                    >
                      {viewer.avatarUrl ? (
                        <Image
                          source={{ uri: viewer.avatarUrl }}
                          style={{ width: 42, height: 42, borderRadius: 21, marginRight: 12 }}
                          contentFit="cover"
                        />
                      ) : (
                        <DefaultUserAvatar
                          size={42}
                          color="#FFFFFF"
                          backgroundColor="rgba(255,255,255,0.12)"
                          style={{ marginRight: 12 }}
                        />
                      )}

                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Text style={{ fontSize: 14.5, fontWeight: '700', color: '#FFFFFF' }} numberOfLines={1}>
                            {viewer.fullName}
                          </Text>
                          {viewer.isVerified && (
                            <Image
                              source={require('../../assets/black-badge.png')}
                              style={{ width: 14, height: 14 }}
                              contentFit="contain"
                              tintColor="#FFFFFF"
                            />
                          )}
                        </View>
                        <Text style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 2 }} numberOfLines={1}>
                          {viewer.location ? `${viewer.location} · ` : ''}
                          {formatTimeAgo(viewer.viewedAt)}
                        </Text>
                      </View>

                      {Boolean(renderStackedProfile || onOpenSellerProfile) && (
                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.45)" />
                      )}
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        )}

        {/* DELETE STORY CONFIRMATION DIALOG */}
        <CenteredConfirmDialog
          inline={true}
          visible={showDeleteConfirm}
          title="Delete story?"
          message="This story will be permanently removed for everyone."
          iconName="trash-outline"
          iconColor="#EF4444"
          cancelText="Cancel"
          confirmText={isDeletingStory ? 'Deleting...' : 'Delete'}
          isDestructive={true}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={handleConfirmDeleteStory}
        />

        {/* IN-FLOW STACKED ADD STORY CAMERA (Layers directly ON TOP — zero cut-off, preserves Discard flow) */}
        {showInlineAddStory && currentSeller && (
          <PostFlowModal
            inline={true}
            visible={showInlineAddStory}
            initialMode="story"
            seller={currentSeller}
            sellerListings={sellerListings}
            onClose={() => setShowInlineAddStory(false)}
            onPostCreated={() => setShowInlineAddStory(false)}
            onStoryCreated={(newStory) => {
              onStoryCreated?.(newStory);
              setShowInlineAddStory(false);
            }}
          />
        )}

        {/* IN-FLOW STACKED VIEWER PUBLIC PROFILE (Opens directly ON TOP of "Seen by" sheet; Back returns right to views) */}
        {stackedViewerProfile && renderStackedProfile && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 450, elevation: 450 }]}>
            {renderStackedProfile(stackedViewerProfile, () => setStackedViewerProfile(null))}
          </View>
        )}

        {visible && <VoiceCallModalPortal zIndex={500} />}

        <SafetyActionsSheet
          inline={true}
          visible={showSafetySheet}
          onClose={() => setShowSafetySheet(false)}
          targetType="story"
          targetId={String(activeStory.id)}
          targetSellerId={activeStory.sellerId}
          targetSellerName={activeStory.sellerName}
          currentSellerId={currentSeller?.id ? String(currentSeller.id) : null}
          onBlockedSeller={() => {
            setShowSafetySheet(false);
            onClose();
          }}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  storyMedia: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  repostAmbientScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
  },
  repostCardCenterWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    zIndex: 15,
  },
  repostFramedCard: {
    width: Math.min(SCREEN_WIDTH * 0.84, 340),
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 14,
  },
  repostCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  repostOwnerAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    marginRight: 8,
  },
  repostOwnerAvatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  repostOwnerAvatarLetter: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  repostOwnerName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    flexShrink: 1,
  },
  repostVerifiedBadge: {
    width: 14,
    height: 14,
    marginLeft: 4,
  },
  repostCardImage: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#0F172A',
  },
  repostCardFooter: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
  },
  repostCardCaption: {
    fontSize: 13,
    lineHeight: 18,
    color: '#1E293B',
  },
  repostCardCaptionOwner: {
    fontWeight: '800',
    color: '#0F172A',
  },
  repostMinimalWrap: {
    width: Math.min(SCREEN_WIDTH * 0.84, 340),
  },
  repostMinimalImage: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    backgroundColor: '#0F172A',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
  },
  repostMinimalHandle: {
    marginTop: 10,
    marginLeft: 4,
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  touchLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    zIndex: 5,
  },
  leftTapZone: {
    width: SCREEN_WIDTH * 0.3,
    height: '100%',
  },
  rightTapZone: {
    width: SCREEN_WIDTH * 0.7,
    height: '100%',
  },
  headerContainer: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: 10,
  },
  progressTrack: {
    flex: 1,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.32)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  sellerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sellerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
  },
  sellerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  sellerAvatarPlaceholder: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  sellerAvatarLetter: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sellerNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sellerName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  timeText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.72)',
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  musicText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.9)',
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerIconBtn: {
    padding: 6,
  },
  bottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 16,
    right: 16,
    gap: 12,
    zIndex: 20,
  },
  captionBox: {
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.58)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    maxWidth: '100%',
  },
  captionText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 20,
  },
  productCtaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 16,
    padding: 9,
    gap: 10,
  },
  productCtaThumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  productCtaInfo: {
    flex: 1,
  },
  productCtaTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  productCtaPrice: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
    marginTop: 1,
  },
  productCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#000000',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    gap: 2,
  },
  productCtaPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ownerFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  ownerViewsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  ownerViewsText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ownerAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  ownerAddBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
});
