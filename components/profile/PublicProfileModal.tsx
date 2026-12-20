import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Modal,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Dimensions,
  Platform,
  Linking,
  Alert,
  RefreshControl,
  TouchableWithoutFeedback,
  LayoutAnimation,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { SkeletonImage } from '../common/SkeletonImage';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { UserConnectionsPage } from './UserConnectionsPage';
import { SuggestedSellersCarousel, SuggestedSellerItem } from '../feed/SuggestedSellersCarousel';
import { CallOptionsSheet } from '../calls/CallOptionsSheet';
import { OnlineDot } from '../common/OnlineDot';
import { useVoiceCall } from '../../lib/calls/voiceCallContext';
import { useUserPresence } from '../../lib/presence/presenceContext';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizeListingTitle, sanitizePlainText } from '../../lib/core/textNormalize';
import { POST_TYPOGRAPHY } from '../../lib/core/typography';
import { supabase } from '../../lib/core/supabase';
import {
  BlockedRelationState,
  blockSeller,
  getCachedBlockedRelation,
  subscribeToBlockChanges,
  unblockSeller,
} from '../../lib/auth/blockService';
import {
  fetchMutualFollowers,
  getCachedMutualFollowers,
  getCachedSellerPostsCount,
  MutualFollowersResult,
  setCachedMutualFollowers,
  setCachedSellerPostsCount,
} from '../../lib/auth/followService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const visitedProfileCache = new Map<
  string,
  {
    category: string | null;
    bio: string | null;
    followersCount: number;
    followingCount: number;
    phone?: string | null;
    whatsappPhone?: string | null;
    postsCount?: number;
    listings?: any[];
  }
>();

interface PublicProfileModalProps {
  visible: boolean;
  onClose: () => void;
  seller: any | null;
  currentSeller: SellerProfile | null;
  sellerListings: any[];
  isFollowing: boolean;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onOpenListingDetail: (item: any) => void;
  followedSellerIds?: string[];
  onSelectSeller?: (seller: any, fromTab?: 'followers' | 'following') => void;
  restoreConnectionsTab?: 'followers' | 'following' | null;
  inline?: boolean;
  allListings?: any[];
  allSellers?: SellerProfile[];
  renderInlineListingDetail?: (listing: any, onCloseDetail: () => void) => React.ReactNode;
  onSellerBlocked?: (blockedSeller: SellerProfile) => void;
}

const formatJoinedDate = (dateStr?: string) => {
  if (!dateStr) return 'Joined November 2026';
  try {
    const d = new Date(dateStr);
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return `Joined ${monthNames[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return 'Joined November 2026';
  }
};

const formatTimeAgo = (dateStr?: string) => {
  if (!dateStr) return 'Recently';
  try {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `${Math.max(1, mins)}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  } catch {
    return 'Recently';
  }
};

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  visible,
  onClose,
  seller,
  currentSeller,
  sellerListings,
  isFollowing,
  onToggleFollow,
  onOpenListingDetail,
  followedSellerIds = [],
  onSelectSeller,
  restoreConnectionsTab,
  inline = false,
  allListings = [],
  allSellers = [],
  renderInlineListingDetail,
  onSellerBlocked,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const cardWidth = (SCREEN_WIDTH - 28 - 10) / 2;
  const scrollViewRef = useRef<any>(null);
  const [gridY, setGridY] = useState(380);
  const [connectionsModalVisible, setConnectionsModalVisible] = useState(false);
  const [inlineListing, setInlineListing] = useState<any | null>(null);
  const [showSuggestedTray, setShowSuggestedTray] = useState(false);
  const [dismissedSuggestedIds, setDismissedSuggestedIds] = useState<string[]>([]);
  const [sessionFollowedIds, setSessionFollowedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) {
      setInlineListing(null);
      setShowSuggestedTray(false);
      setDismissedSuggestedIds([]);
      setSessionFollowedIds([]);
    } else {
      setSessionFollowedIds([]);
    }
  }, [visible, seller?.id]);

  // Compute related real accounts (same category + same hub/location + verified boost — zero mock data)
  const relatedSellers = useMemo<SuggestedSellerItem[]>(() => {
    if (!seller) return [];

    const visitedCategories = new Set(
      sellerListings
        .map((l) => String(l?.category || '').toLowerCase().trim())
        .filter(Boolean)
    );
    const visitedHub = String(seller.location || '')
      .split(',')[0]
      .toLowerCase()
      .trim();

    const sellerMap = new Map<
      string,
      { item: SuggestedSellerItem; score: number }
    >();

    for (const item of allListings) {
      const s = item?.sellers;
      const sid = s?.id || item?.seller_id;
      if (!sid || sid === seller.id || sid === currentSeller?.id) continue;

      const cat = String(item?.category || '').toLowerCase().trim();
      const loc = String(s?.location || item?.location || '');
      const hub = loc.split(',')[0].toLowerCase().trim();

      let score = 0;
      const reasons: string[] = [];
      if (cat && visitedCategories.has(cat)) {
        score += 3;
        reasons.push('Similar category');
      }
      if (hub && visitedHub && hub === visitedHub) {
        score += 2;
        reasons.push(loc.split(',')[0].trim());
      }
      if (s?.is_verified) {
        score += 1;
      }

      const existing = sellerMap.get(sid);
      if (!existing || score > existing.score) {
        const subtitle =
          reasons.length > 0
            ? reasons.slice(0, 2).join(' · ')
            : loc
            ? loc.split(',')[0].trim()
            : 'Suggested for you';

        sellerMap.set(sid, {
          score,
          item: {
            id: sid,
            full_name: s?.full_name || 'Nia Seller',
            avatar_url: s?.avatar_url || null,
            location: loc || 'Dar es Salaam',
            is_verified: Boolean(s?.is_verified),
            phone: s?.phone,
            created_at: s?.created_at,
            subtitle,
          },
        });
      }
    }

    // Also include all real users from public.sellers directory so accounts without recent posts appear
    for (const s of allSellers) {
      const sid = s?.id;
      if (!sid || sid === seller.id || sid === currentSeller?.id) continue;
      if (sellerMap.has(sid)) continue;

      const loc = String(s.location || '');
      const hub = loc.split(',')[0].toLowerCase().trim();
      let score = 0;
      if (hub && visitedHub && hub === visitedHub) score += 2;
      if (s.is_verified) score += 1;

      sellerMap.set(sid, {
        score,
        item: {
          id: sid,
          full_name: s.full_name || 'Nia Member',
          avatar_url: s.avatar_url || null,
          location: loc || 'Tanzania',
          is_verified: Boolean(s.is_verified),
          phone: s.phone,
          created_at: s.created_at,
          subtitle: loc ? loc.split(',')[0].trim() : 'On Nia',
        },
      });
    }

    const ranked = Array.from(sellerMap.values())
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item)
      .slice(0, 12);

    return ranked.filter(
      (s) =>
        !dismissedSuggestedIds.includes(s.id) &&
        (!followedSellerIds.includes(s.id) || sessionFollowedIds.includes(s.id))
    );
  }, [
    allListings,
    allSellers,
    seller,
    sellerListings,
    currentSeller?.id,
    dismissedSuggestedIds,
    followedSellerIds,
    sessionFollowedIds,
  ]);

  const handleToggleSuggestedTray = () => {
    triggerHaptic();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setShowSuggestedTray((prev) => !prev);
  };
  const [connectionsInitialTab, setConnectionsInitialTab] = useState<'mutual' | 'followers' | 'following'>('followers');
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);
  const [isUnblocking, setIsUnblocking] = useState(false);
  const [blockedRelation, setBlockedRelation] = useState<BlockedRelationState>(() =>
    getCachedBlockedRelation(currentSeller?.id)
  );

  useEffect(() => {
    setBlockedRelation(getCachedBlockedRelation(currentSeller?.id));
    const unsubscribe = subscribeToBlockChanges((next) => {
      setBlockedRelation(next);
    });
    return unsubscribe;
  }, [currentSeller?.id]);

  useEffect(() => {
    setShowOptionsMenu(false);
    setShowBlockDialog(false);
    setIsBlocking(false);
    setIsUnblocking(false);
    setShowCallSheet(false);
  }, [seller?.id, visible]);

  // Restore connections page when navigating back from visited profile
  useEffect(() => {
    if (restoreConnectionsTab) {
      setConnectionsInitialTab(restoreConnectionsTab);
      setConnectionsModalVisible(true);
    }
  }, [restoreConnectionsTab]);

  const activeSellerId = seller?.id ? String(seller.id) : '';
  const directorySeller = useMemo(
    () => (activeSellerId ? allSellers.find((s) => String(s?.id) === activeSellerId) : null),
    [allSellers, activeSellerId]
  );

  const { activeCall, startInAppCall } = useVoiceCall();
  const isSelfSeller = Boolean(
    currentSeller?.id && seller?.id && String(currentSeller.id) === String(seller.id)
  );
  const sellerPresence = useUserPresence(
    visible && !isSelfSeller && seller?.id ? String(seller.id) : null,
    {
      lastSeenAt: seller?.last_seen_at,
      showOnlineStatus: seller?.show_online_status,
    }
  );
  const [showCallSheet, setShowCallSheet] = useState(false);

  const [liveSnapshot, setLiveSnapshot] = useState<{
    sellerId: string;
    followersCount: number;
    followingCount: number;
    category: string | null;
    bio: string | null;
    phone?: string | null;
    whatsappPhone?: string | null;
  } | null>(null);
  const [followDelta, setFollowDelta] = useState<{ sellerId: string; delta: number }>({
    sellerId: '',
    delta: 0,
  });
  const [liveListingsSnapshot, setLiveListingsSnapshot] = useState<{
    sellerId: string;
    items: any[];
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const cachedProfile = activeSellerId ? visitedProfileCache.get(activeSellerId) : undefined;
  const mutualsCacheKey =
    currentSeller?.id && activeSellerId ? `${currentSeller.id}:${activeSellerId}` : '';
  const [mutualsSnapshot, setMutualsSnapshot] = useState<{
    key: string;
    data: MutualFollowersResult;
  } | null>(null);
  const activeMutuals: MutualFollowersResult = useMemo(() => {
    if (!mutualsCacheKey || !currentSeller?.id || String(currentSeller.id) === activeSellerId) {
      return { mutuals: [], totalCount: 0 };
    }
    if (mutualsSnapshot && mutualsSnapshot.key === mutualsCacheKey) {
      return mutualsSnapshot.data;
    }
    return getCachedMutualFollowers(currentSeller.id, activeSellerId) ?? { mutuals: [], totalCount: 0 };
  }, [mutualsCacheKey, currentSeller?.id, activeSellerId, mutualsSnapshot]);
  const activeLive =
    liveSnapshot && liveSnapshot.sellerId === activeSellerId ? liveSnapshot : null;
  const activeDelta = followDelta.sellerId === activeSellerId ? followDelta.delta : 0;

  const liveCategory = activeLive
    ? activeLive.category
    : seller?.category !== undefined
    ? seller.category || null
    : directorySeller?.category !== undefined
    ? directorySeller.category || null
    : cachedProfile?.category ?? null;

  const liveBio = activeLive
    ? activeLive.bio
    : seller?.bio !== undefined
    ? seller.bio || null
    : directorySeller?.bio !== undefined
    ? directorySeller.bio || null
    : cachedProfile?.bio ?? null;

  const resolvedSellerPhone = String(
    activeLive?.phone ||
      activeLive?.whatsappPhone ||
      seller?.phone ||
      seller?.whatsapp_phone ||
      directorySeller?.phone ||
      directorySeller?.whatsapp_phone ||
      cachedProfile?.phone ||
      cachedProfile?.whatsappPhone ||
      ''
  ).trim();

  const hydratedSellerForCall = useMemo(() => {
    if (!seller) return seller;
    return {
      ...seller,
      phone: resolvedSellerPhone || null,
      whatsapp_phone:
        activeLive?.whatsappPhone ||
        seller?.whatsapp_phone ||
        directorySeller?.whatsapp_phone ||
        cachedProfile?.whatsappPhone ||
        null,
    };
  }, [seller, resolvedSellerPhone, activeLive?.whatsappPhone, directorySeller?.whatsapp_phone, cachedProfile?.whatsappPhone]);

  const baseFollowersCount = activeLive
    ? activeLive.followersCount
    : seller?.followers_count != null
    ? Math.max(0, Number(seller.followers_count))
    : directorySeller?.followers_count != null
    ? Math.max(0, Number(directorySeller.followers_count))
    : cachedProfile?.followersCount ?? 0;

  const followersCount = Math.max(0, baseFollowersCount + activeDelta);

  const followingCount = activeLive
    ? activeLive.followingCount
    : seller?.following_count != null
    ? Math.max(0, Number(seller.following_count))
    : directorySeller?.following_count != null
    ? Math.max(0, Number(directorySeller.following_count))
    : cachedProfile?.followingCount ?? 0;

  const displayListings =
    liveListingsSnapshot && liveListingsSnapshot.sellerId === activeSellerId
      ? liveListingsSnapshot.items
      : cachedProfile?.listings ?? sellerListings;

  const prefetchedPostsCount = activeSellerId
    ? getCachedSellerPostsCount(activeSellerId)
    : undefined;

  const postsCount =
    liveListingsSnapshot && liveListingsSnapshot.sellerId === activeSellerId
      ? liveListingsSnapshot.items.length
      : cachedProfile?.postsCount != null
      ? cachedProfile.postsCount
      : prefetchedPostsCount != null
      ? prefetchedPostsCount
      : displayListings.length;

  const fetchLiveProfileData = useCallback(
    async (targetSellerId: string) => {
      try {
        const viewerId = currentSeller?.id ? String(currentSeller.id) : '';
        const shouldFetchMutuals = Boolean(viewerId && viewerId !== targetSellerId);
        const excludeIds = viewerId ? [viewerId, ...blockedRelation.excludedIds] : [];

        const [sellerRes, listingsRes, mutualsRes] = await Promise.all([
          supabase.from('sellers').select('*').eq('id', targetSellerId).maybeSingle(),
          supabase
            .from('listings')
            .select(
              '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
            )
            .eq('seller_id', targetSellerId)
            .order('created_at', { ascending: false })
            .limit(80),
          shouldFetchMutuals
            ? fetchMutualFollowers(targetSellerId, followedSellerIds, excludeIds)
            : Promise.resolve<MutualFollowersResult | null>(null),
        ]);

        const nextListings =
          !listingsRes.error && Array.isArray(listingsRes.data) ? listingsRes.data : null;
        if (nextListings) {
          setCachedSellerPostsCount(targetSellerId, nextListings.length);
          setLiveListingsSnapshot({ sellerId: targetSellerId, items: nextListings });
        }

        if (sellerRes.data) {
          const prevCached = visitedProfileCache.get(targetSellerId);
          const nextPostsCount = nextListings
            ? nextListings.length
            : prevCached?.postsCount ?? getCachedSellerPostsCount(targetSellerId);
          const snapshot = {
            sellerId: targetSellerId,
            followersCount: Math.max(0, Number(sellerRes.data.followers_count ?? 0)),
            followingCount: Math.max(0, Number(sellerRes.data.following_count ?? 0)),
            category: sellerRes.data.category || null,
            bio: sellerRes.data.bio || null,
            phone: sellerRes.data.phone || null,
            whatsappPhone: sellerRes.data.whatsapp_phone || null,
          };
          visitedProfileCache.set(targetSellerId, {
            category: snapshot.category,
            bio: snapshot.bio,
            followersCount: snapshot.followersCount,
            followingCount: snapshot.followingCount,
            phone: snapshot.phone,
            whatsappPhone: snapshot.whatsappPhone,
            postsCount: nextPostsCount,
            listings: nextListings || prevCached?.listings,
          });
          setLiveSnapshot(snapshot);
          setFollowDelta((prev) =>
            prev.sellerId === targetSellerId ? { sellerId: '', delta: 0 } : prev
          );
        }

        if (shouldFetchMutuals && mutualsRes) {
          const key = `${viewerId}:${targetSellerId}`;
          setCachedMutualFollowers(viewerId, targetSellerId, mutualsRes);
          setMutualsSnapshot({ key, data: mutualsRes });
        }
      } catch {
        // Keep prop-provided listings on transient network error
      }
    },
    [currentSeller?.id, followedSellerIds, blockedRelation.excludedIds]
  );

  // Refresh live counts, full post list, and mutual followers together in one parallel batch
  useEffect(() => {
    if (!visible || !seller?.id) return;
    void fetchLiveProfileData(String(seller.id));
  }, [visible, seller?.id, fetchLiveProfileData]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const handleScrollToPosts = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    scrollViewRef.current?.scrollTo({ y: Math.max(0, gridY - 10), animated: true });
  };

  const handleOpenConnections = (tab: 'mutual' | 'followers' | 'following') => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setConnectionsInitialTab(tab);
    setConnectionsModalVisible(true);
  };

  const onRefresh = React.useCallback(async () => {
    if (!seller?.id) return;
    setRefreshing(true);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    await fetchLiveProfileData(String(seller.id));
    setRefreshing(false);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
  }, [seller?.id, fetchLiveProfileData]);

  const handleToggleFollowPress = () => {
    if (!seller) return;
    triggerHaptic();
    const sid = String(seller.id);
    setFollowDelta((prev) => ({
      sellerId: sid,
      delta: (prev.sellerId === sid ? prev.delta : 0) + (isFollowing ? -1 : 1),
    }));
    if (!isFollowing && !showSuggestedTray) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setShowSuggestedTray(true);
    }
    onToggleFollow(seller.id, seller.full_name);
  };

  const handleCallSeller = () => {
    if (!seller) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setShowCallSheet(true);
  };

  const handleDirectPhoneCall = () => {
    if (!resolvedSellerPhone) {
      Alert.alert('Phone Unavailable', 'This seller has not provided a direct phone number.');
      return;
    }
    const cleanPhone = resolvedSellerPhone.replace(/[^0-9+]/g, '');
    if (!cleanPhone) {
      Alert.alert('Phone Unavailable', 'This seller has not provided a direct phone number.');
      return;
    }
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Error', 'Unable to initiate call on this device.');
    });
  };

  const slideX = useRef(new Animated.Value(SCREEN_WIDTH)).current;
  const isClosingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const subOverlayOpenRef = useRef(false);
  subOverlayOpenRef.current = Boolean(
    inlineListing || connectionsModalVisible || showOptionsMenu || showBlockDialog || showCallSheet || activeCall
  );

  const handleAnimatedClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    Animated.timing(slideX, {
      toValue: SCREEN_WIDTH,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      isClosingRef.current = false;
      onCloseRef.current();
    });
  }, [slideX]);

  useEffect(() => {
    if (visible && seller?.id) {
      isClosingRef.current = false;
      slideX.setValue(SCREEN_WIDTH);
      Animated.timing(slideX, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  }, [visible, seller?.id, slideX]);

  useEffect(() => {
    if (!visible || !seller?.id) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeCall) {
        return false;
      }
      if (showCallSheet) {
        setShowCallSheet(false);
        return true;
      }
      if (showBlockDialog) {
        if (!isBlocking) setShowBlockDialog(false);
        return true;
      }
      if (showOptionsMenu) {
        setShowOptionsMenu(false);
        return true;
      }
      if (inlineListing) {
        setInlineListing(null);
        return true;
      }
      if (connectionsModalVisible) {
        setConnectionsModalVisible(false);
        return true;
      }
      handleAnimatedClose();
      return true;
    });
    return () => sub.remove();
  }, [
    visible,
    seller?.id,
    showBlockDialog,
    isBlocking,
    showOptionsMenu,
    inlineListing,
    connectionsModalVisible,
    showCallSheet,
    activeCall,
    handleAnimatedClose,
  ]);

  const edgeBackPanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (evt, gesture) =>
        !subOverlayOpenRef.current &&
        !isClosingRef.current &&
        evt.nativeEvent.pageX <= 32 &&
        gesture.dx > 10 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3,
      onPanResponderMove: (_evt, gesture) => {
        slideX.setValue(Math.max(0, gesture.dx));
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx > SCREEN_WIDTH * 0.28 || gesture.vx > 0.65) {
          isClosingRef.current = true;
          Animated.timing(slideX, {
            toValue: SCREEN_WIDTH,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => {
            isClosingRef.current = false;
            onCloseRef.current();
          });
        } else {
          Animated.spring(slideX, {
            toValue: 0,
            friction: 9,
            tension: 120,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(slideX, {
          toValue: 0,
          friction: 9,
          tension: 120,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const isMyOwnProfile = currentSeller?.id === seller?.id;
  const isBlockedByMe = Boolean(
    !isMyOwnProfile && seller?.id && blockedRelation.blockedByMe.includes(String(seller.id))
  );
  const isBlockedBySeller = Boolean(
    !isMyOwnProfile && seller?.id && blockedRelation.blockedMe.includes(String(seller.id))
  );

  if (!visible || !seller) return null;

  const profileBody = (
    <>
      <StatusBar style={colors.statusBar} />
      <View style={[styles.container, { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 44 : 12) }]}>
        {/* TOP BAR: Back Arrow on Left | Options on Right */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.navBtn}
            onPress={() => {
              triggerHaptic();
              handleAnimatedClose();
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>

          <Text style={styles.topBarTitle} numberOfLines={1}>
            {sanitizeDisplayName(seller.full_name, 'Seller Profile')}
          </Text>

          {!isMyOwnProfile && !isBlockedByMe && !isBlockedBySeller ? (
            <TouchableOpacity
              style={styles.navBtn}
              onPress={() => {
                triggerHaptic();
                setShowOptionsMenu((prev) => !prev);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
            >
              <Ionicons name="ellipsis-vertical" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          ) : (
            <View style={styles.navBtn} />
          )}
        </View>

        <ScrollView
          ref={scrollViewRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 40 + insets.bottom },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textPrimary}
              colors={[colors.textPrimary]}
            />
          }
        >
          {isBlockedByMe ? (
            <View style={styles.blockedStateBox}>
              <View style={[styles.blockedIconCircle, { backgroundColor: colors.dangerBg }]}>
                <Ionicons name="ban-outline" size={32} color={colors.danger} />
              </View>
              <Text style={styles.blockedStateTitle}>
                You blocked {sanitizeDisplayName(seller.full_name, 'this account')}
              </Text>
              <Text style={styles.blockedStateSubtitle}>
                You won&apos;t see their listings, stories, or profile updates on Nia.
              </Text>
              <TouchableOpacity
                style={styles.blockedUnblockBtn}
                disabled={isUnblocking}
                onPress={async () => {
                  if (!currentSeller?.id || !seller?.id || isUnblocking) return;
                  triggerHaptic();
                  setIsUnblocking(true);
                  const res = await unblockSeller(String(currentSeller.id), String(seller.id));
                  setIsUnblocking(false);
                  if (!res.ok) {
                    Alert.alert('Error', res.error || 'Could not unblock this account.');
                  }
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.blockedUnblockBtnText}>
                  {isUnblocking ? 'Unblocking...' : 'Unblock'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : isBlockedBySeller ? (
            <View style={styles.blockedStateBox}>
              <View style={[styles.blockedIconCircle, { backgroundColor: colors.surface }]}>
                <Ionicons name="person-outline" size={32} color={colors.textMuted} />
              </View>
              <Text style={styles.blockedStateTitle}>Profile Unavailable</Text>
              <Text style={styles.blockedStateSubtitle}>
                This profile isn&apos;t available right now.
              </Text>
            </View>
          ) : (
            <>
          {/* CENTERED PROFILE SECTION */}
          <View style={styles.profileCenterSection}>
            {/* 1. Centered Profile Image */}
            <View style={styles.profileAvatarOuter}>
              <View style={styles.profileAvatarWrap}>
                {seller.avatar_url ? (
                  <Image source={{ uri: seller.avatar_url }} style={styles.profileAvatarImg} />
                ) : (
                  <DefaultUserAvatar size={90} />
                )}
              </View>
              {!isMyOwnProfile && sellerPresence.isOnline && (
                <OnlineDot size={17} borderColor={colors.bg} borderWidth={2.5} />
              )}
            </View>

            {/* 2. Name Below It */}
            <View style={styles.profileNameRow}>
              <Text style={styles.profileName} numberOfLines={1}>
                {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
              </Text>
              {Boolean(seller.is_verified) && (
                <Image
                  source={require('../../assets/black-badge.png')}
                  style={styles.detailVerifiedBadge}
                  contentFit="contain"
                  tintColor={colors.logoTint}
                />
              )}
            </View>

            {!isMyOwnProfile && Boolean(sellerPresence.label) && (
              <View style={styles.presenceStatusRow}>
                {sellerPresence.isOnline && <View style={styles.presenceInlineDot} />}
                <Text
                  style={[
                    styles.presenceStatusText,
                    sellerPresence.isOnline && { color: colors.success, fontWeight: '700' },
                  ]}
                >
                  {sellerPresence.label}
                </Text>
              </View>
            )}

            {/* 3. Category, Bio & Compact Location + Joined Date */}
            <View style={styles.profileMetaContainer}>
              {Boolean(liveCategory) && (
                <Text style={styles.profileCategoryTag} numberOfLines={1}>
                  {liveCategory}
                </Text>
              )}

              {Boolean(liveBio) && (
                <Text style={styles.profileBioText} numberOfLines={3}>
                  {sanitizePlainText(liveBio)}
                </Text>
              )}

              <View style={styles.profileCompactMetaRow}>
                <View style={styles.profileMetaRow}>
                  <Ionicons name="location-sharp" size={13} color={colors.textSecondary} style={{ marginRight: 3 }} />
                  <Text style={styles.profileMetaText} numberOfLines={1}>
                    {seller.location || 'Dar es Salaam, Tanzania'}
                  </Text>
                </View>
              </View>
            </View>

            {/* 4. Stats Below It (Clickable with full-page flow and scroll snap) */}
            <View style={styles.profileStatsRow}>
              <TouchableOpacity
                style={styles.profileStatItem}
                onPress={handleScrollToPosts}
                activeOpacity={0.7}
              >
                <Text style={styles.profileStatNum}>
                  {postsCount.toLocaleString('en-US')}
                </Text>
                <Text style={styles.profileStatLabel}>posts</Text>
              </TouchableOpacity>

              <View style={styles.profileStatDivider} />

              <TouchableOpacity
                style={styles.profileStatItem}
                onPress={() => handleOpenConnections('followers')}
                activeOpacity={0.7}
              >
                <Text style={styles.profileStatNum}>
                  {followersCount.toLocaleString('en-US')}
                </Text>
                <Text style={styles.profileStatLabel}>followers</Text>
              </TouchableOpacity>

              <View style={styles.profileStatDivider} />

              <TouchableOpacity
                style={styles.profileStatItem}
                onPress={() => handleOpenConnections('following')}
                activeOpacity={0.7}
              >
                <Text style={styles.profileStatNum}>
                  {followingCount.toLocaleString('en-US')}
                </Text>
                <Text style={styles.profileStatLabel}>following</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* 5. ACTION BUTTONS: Mutuals ("Followed by...") + Follow/Following, Call & Suggested Accounts Toggle */}
          {!isMyOwnProfile && (
            <>
              {activeMutuals.mutuals.length > 0 && (() => {
                const first = activeMutuals.mutuals[0];
                const second = activeMutuals.mutuals[1];
                const total = activeMutuals.totalCount;
                const remaining = total - 2;
                return (
                  <TouchableOpacity
                    style={styles.followedByRow}
                    onPress={() => handleOpenConnections('mutual')}
                    activeOpacity={0.75}
                  >
                    <View style={styles.followedByAvatars}>
                      {activeMutuals.mutuals.slice(0, 3).map((m, idx) => (
                        <View
                          key={m.id}
                          style={[
                            styles.followedByAvatarWrap,
                            {
                              marginLeft: idx === 0 ? 0 : -11,
                              zIndex: 3 - idx,
                            },
                          ]}
                        >
                          {m.avatar_url ? (
                            <Image
                              source={{ uri: m.avatar_url }}
                              style={styles.followedByAvatarImg}
                              contentFit="cover"
                            />
                          ) : (
                            <DefaultUserAvatar
                              size={30}
                              color={colors.textMuted}
                              backgroundColor={colors.surface}
                            />
                          )}
                        </View>
                      ))}
                    </View>

                    <Text style={styles.followedByText} numberOfLines={2}>
                      {'Followed by '}
                      <Text style={styles.followedByName}>{first.full_name}</Text>
                      {total === 2 && second ? (
                        <>
                          {' and '}
                          <Text style={styles.followedByName}>{second.full_name}</Text>
                        </>
                      ) : total >= 3 && second ? (
                        <>
                          {', '}
                          <Text style={styles.followedByName}>{second.full_name}</Text>
                          {' and '}
                          <Text style={styles.followedByName}>
                            {remaining === 1 ? '1 other' : `${remaining} others`}
                          </Text>
                        </>
                      ) : null}
                    </Text>
                  </TouchableOpacity>
                );
              })()}

              <View style={[styles.actionsRow, showSuggestedTray && { marginBottom: 14 }]}>
                {/* Follow / Following Button */}
                <TouchableOpacity
                  style={[
                    styles.followBtn,
                    isFollowing && styles.followBtnActive,
                  ]}
                  onPress={handleToggleFollowPress}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.followBtnText,
                      isFollowing && styles.followBtnTextActive,
                    ]}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </Text>
                </TouchableOpacity>

                {/* Call Button (White with black strip) */}
                <TouchableOpacity
                  style={styles.callBtn}
                  onPress={handleCallSeller}
                  activeOpacity={0.8}
                >
                  <Text style={styles.callBtnText}>Call</Text>
                </TouchableOpacity>

                {/* Suggested Accounts Toggle Button (+Person, Instagram Style) */}
                <TouchableOpacity
                  style={[
                    styles.suggestToggleBtn,
                    showSuggestedTray && styles.suggestToggleBtnActive,
                  ]}
                  onPress={handleToggleSuggestedTray}
                  activeOpacity={0.8}
                  accessibilityLabel="Suggested accounts"
                >
                  <Ionicons
                    name={showSuggestedTray ? 'person-add' : 'person-add-outline'}
                    size={18}
                    color={showSuggestedTray ? colors.primaryText : colors.secondaryText}
                  />
                </TouchableOpacity>
              </View>

              {/* Expandable "Suggested for you" Related Accounts Tray */}
              {showSuggestedTray && relatedSellers.length > 0 && (
                <View style={styles.suggestedTrayWrap}>
                  <SuggestedSellersCarousel
                    sellers={relatedSellers}
                    followedSellerIds={followedSellerIds}
                    onToggleFollow={(sid, sname) => {
                      if (!followedSellerIds.includes(sid)) {
                        setSessionFollowedIds((prev) => (prev.includes(sid) ? prev : [...prev, sid]));
                      }
                      onToggleFollow(sid, sname);
                    }}
                    onOpenSellerProfile={(target) => {
                      if (onSelectSeller) {
                        onSelectSeller(target);
                      }
                    }}
                    onDismissSeller={(sid) => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setDismissedSuggestedIds((prev) => [...prev, sid]);
                    }}
                    onDismissSection={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setShowSuggestedTray(false);
                    }}
                  />
                </View>
              )}
            </>
          )}

          {/* 6. SELLER'S LISTINGS GRID */}
          {displayListings.length === 0 ? (
            <View style={styles.emptyGrid}>
              <View style={styles.emptyGridIconCircle}>
                <Ionicons name="camera-outline" size={30} color={colors.textMuted} />
              </View>
              <Text style={styles.emptyGridTitle}>No posts yet</Text>
            </View>
          ) : (
            <View
              style={styles.gridContainer}
              onLayout={(e) => setGridY(e.nativeEvent.layout.y)}
            >
              {displayListings.map((item: any) => {
                const isVideo = item.media_type === 'video' || Boolean(item.video_url);
                const thumb =
                  item.thumbnail_url ||
                  (Array.isArray(item.images) && item.images[0]
                    ? item.images[0]
                    : item.image_url ||
                      'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp');

                const rawPrice = item.price_tzs || item.price;
                const numPrice =
                  typeof rawPrice === 'string'
                    ? parseFloat(rawPrice.replace(/[^0-9.]/g, ''))
                    : rawPrice;
                const formattedPriceNum =
                  !isNaN(numPrice) && numPrice !== undefined && numPrice !== null
                    ? numPrice.toLocaleString('en-US')
                    : '0';

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.listingCard, { width: cardWidth }]}
                    onPress={() => {
                      triggerHaptic();
                      if (renderInlineListingDetail) {
                        setInlineListing(item);
                      } else {
                        onOpenListingDetail(item);
                      }
                    }}
                    activeOpacity={0.92}
                  >
                    <View style={styles.listingImageWrap}>
                      <SkeletonImage
                        source={{ uri: thumb }}
                        style={styles.listingCardImage}
                        contentFit="cover"
                      />
                      {isVideo && (
                        <View style={styles.listingVideoBadge}>
                          <Ionicons name="play" size={12} color="#FFFFFF" style={{ marginLeft: 1 }} />
                        </View>
                      )}
                    </View>

                    <View style={styles.listingBody}>
                      <Text style={styles.listingTitle} numberOfLines={1}>
                        {sanitizeListingTitle(item.title, 'Product Item')}
                      </Text>
                      <Text style={styles.listingPrice}>
                        {formattedPriceNum} <Text style={styles.currencyText}>TZS</Text>
                      </Text>

                      {/* Stats on Bottom Left | Duration on Bottom Right */}
                      <View style={styles.listingStatsRow}>
                        <View style={styles.listingStatsLeft}>
                          <View style={styles.listingStatItem}>
                            <Ionicons
                              name="eye-outline"
                              size={12}
                              color={colors.textPrimary}
                              style={{ marginRight: 3 }}
                            />
                            <Text style={styles.listingStatText}>{item.views_count || 0}</Text>
                          </View>

                          <View style={styles.listingStatItem}>
                            <Ionicons
                              name="call-outline"
                              size={11}
                              color={colors.textPrimary}
                              style={{ marginRight: 3 }}
                            />
                            <Text style={styles.listingStatText}>{item.calls_count || 0}</Text>
                          </View>

                          <View style={styles.listingStatItem}>
                            <Ionicons
                              name="bag-handle-outline"
                              size={11}
                              color={colors.textPrimary}
                              style={{ marginRight: 3 }}
                            />
                            <Text style={styles.listingStatText}>
                              {item.orders_count || item.texts_count || 0}
                            </Text>
                          </View>
                        </View>

                        <Text style={styles.listingDurationText}>
                          {formatTimeAgo(item.created_at)}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
            </>
          )}
        </ScrollView>

        {/* FULL-PAGE FLOW: Mutual, Followers & Following */}
        <UserConnectionsPage
          inline={true}
          visible={connectionsModalVisible}
          onClose={() => setConnectionsModalVisible(false)}
          initialTab={connectionsInitialTab}
          user={seller}
          isMyOwnProfile={false}
          followedSellerIds={followedSellerIds}
          allSellers={allSellers}
          currentSellerId={currentSeller?.id}
          blockedIds={blockedRelation.excludedIds}
          initialMutualCount={activeMutuals.totalCount}
          onToggleFollow={onToggleFollow}
          renderStackedProfile={(selected, onCloseProfile) => (
            <PublicProfileModal
              inline={true}
              visible={true}
              seller={selected}
              onClose={onCloseProfile}
              currentSeller={currentSeller}
              sellerListings={allListings.filter(
                (l) => String(l.seller_id || l.sellers?.id) === String(selected.id)
              )}
              allListings={allListings}
              allSellers={allSellers}
              isFollowing={followedSellerIds.includes(String(selected.id))}
              followedSellerIds={followedSellerIds}
              onToggleFollow={onToggleFollow}
              onOpenListingDetail={onOpenListingDetail}
              renderInlineListingDetail={renderInlineListingDetail}
            />
          )}
          onSelectUser={(selected) => {
            setConnectionsModalVisible(false);
            if (onSelectSeller) {
              onSelectSeller(selected, connectionsInitialTab === 'following' ? 'following' : 'followers');
            }
          }}
        />

        {/* DROPDOWN OPTIONS MENU: Block */}
        {showOptionsMenu && (
          <Modal
            visible={showOptionsMenu}
            transparent
            animationType="none"
            onRequestClose={() => setShowOptionsMenu(false)}
          >
            <TouchableWithoutFeedback onPress={() => setShowOptionsMenu(false)}>
              <View style={styles.optionsMenuBackdrop}>
                <TouchableWithoutFeedback>
                  <View
                    style={[
                      styles.optionsDropdown,
                      {
                        top: Math.max(insets.top, Platform.OS === 'ios' ? 44 : 12) + 44,
                      },
                    ]}
                  >
                    {/* Block Option */}
                    <TouchableOpacity
                      style={styles.optionsMenuItem}
                      onPress={() => {
                        triggerHaptic();
                        setShowOptionsMenu(false);
                        setShowBlockDialog(true);
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="ban-outline" size={17} color="#EF4444" />
                      <Text style={styles.optionsMenuTextDestructive}>Block</Text>
                    </TouchableOpacity>
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </Modal>
        )}

        {/* BLOCK CONFIRMATION DIALOG */}
        <CenteredConfirmDialog
          inline={true}
          visible={showBlockDialog}
          title={`Block ${sanitizeDisplayName(seller?.full_name, 'this seller')}?`}
          message="They won't be able to view your profile or listings on Nia, and you won't see theirs. They won't be notified."
          confirmText={isBlocking ? 'Blocking...' : 'Block'}
          cancelText="Cancel"
          isDestructive={true}
          iconName="ban-outline"
          iconColor="#EF4444"
          onCancel={() => {
            if (!isBlocking) setShowBlockDialog(false);
          }}
          onConfirm={async () => {
            if (isBlocking) return;
            if (!currentSeller?.id || !seller?.id) {
              setShowBlockDialog(false);
              return;
            }
            setIsBlocking(true);
            const res = await blockSeller(String(currentSeller.id), String(seller.id));
            setIsBlocking(false);
            if (!res.ok) {
              setShowBlockDialog(false);
              Alert.alert('Block Failed', res.error || 'Could not block this account. Please try again.');
              return;
            }
            setShowBlockDialog(false);
            triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
            onSellerBlocked?.(seller);
            onClose();
          }}
        />

        {/* IN-FLOW STACKED LISTING DETAIL (Opens smoothly ON TOP of Public Profile — zero cut-off) */}
        {inlineListing && renderInlineListingDetail
          ? renderInlineListingDetail(inlineListing, () => setInlineListing(null))
          : null}

        {/* IN-FLOW CALL SELLER PAGE (Same right-to-left Call Seller flow, Call-only) */}
        <CallOptionsSheet
          visible={showCallSheet}
          seller={hydratedSellerForCall}
          onClose={() => setShowCallSheet(false)}
          onCallInApp={() => {
            if (currentSeller?.id && activeSellerId === String(currentSeller.id)) {
              Alert.alert('Your Profile', 'You cannot place an in-app call to yourself.');
              return;
            }
            void startInAppCall({
              callee: hydratedSellerForCall,
            });
          }}
          onCallPhone={handleDirectPhoneCall}
        />
      </View>
    </>
  );

  const backdropOpacity = slideX.interpolate({
    inputRange: [0, SCREEN_WIDTH],
    outputRange: [0.28, 0],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { zIndex: inline ? 260 : 250, elevation: inline ? 26 : 25 },
      ]}
      pointerEvents="box-none"
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: '#000000', opacity: backdropOpacity },
        ]}
      />
      <Animated.View
        {...edgeBackPanResponder.panHandlers}
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: colors.bg,
            transform: [{ translateX: slideX }],
          },
        ]}
      >
        {profileBody}
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  navBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    maxWidth: SCREEN_WIDTH - 110,
  },
  scrollContent: {
    paddingTop: 16,
  },

  /* Center Profile Section */
  profileCenterSection: {
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  profileAvatarOuter: {
    position: 'relative',
    width: 90,
    height: 90,
    marginBottom: 12,
  },
  profileAvatarWrap: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: colors.iconBg,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  presenceStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginBottom: 6,
  },
  presenceInlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#22C55E',
  },
  presenceStatusText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  profileAvatarImg: {
    width: '100%',
    height: '100%',
  },
  profileAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBg,
  },
  profileAvatarPlaceholderText: {
    fontSize: 34,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  profileName: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  detailVerifiedBadge: {
    width: 16,
    height: 16,
    marginLeft: 6,
  },
  profileMetaContainer: {
    alignItems: 'center',
    gap: 4,
    marginBottom: 16,
  },
  profileCategoryTag: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  profileBioText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 14,
    marginBottom: 4,
  },
  profileCompactMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
  profileMetaDot: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
  },
  profileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileMetaText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textSecondary,
  },

  /* Stats Row with Separators */
  profileStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    paddingVertical: 10,
    marginTop: 4,
  },
  profileStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  profileStatNum: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  profileStatLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  profileStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },

  /* Mutual Followers ("Followed by ...") */
  followedByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  followedByAvatars: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  followedByAvatarWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: colors.bg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  followedByAvatarImg: {
    width: '100%',
    height: '100%',
  },
  followedByText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  followedByName: {
    fontWeight: '700',
    color: colors.textPrimary,
  },

  /* Action Buttons (Follow | Call | +Suggest) */
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 26,
  },
  followBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followBtnActive: {
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
  },
  followBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },
  followBtnTextActive: {
    color: colors.secondaryText,
  },
  callBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.secondaryText,
  },
  suggestToggleBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestToggleBtnActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  suggestedTrayWrap: {
    marginBottom: 16,
  },

  /* Grid Heading */
  gridSectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  gridContainer: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  listingCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: 10,
  },
  listingImageWrap: {
    width: '100%',
    aspectRatio: 1.05,
    backgroundColor: colors.iconBg,
    position: 'relative',
  },
  listingVideoBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listingCardImage: {
    width: '100%',
    height: '100%',
  },
  listingBody: {
    padding: 10,
  },
  listingTitle: {
    ...POST_TYPOGRAPHY.gridTitle,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  listingPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  currencyText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  listingStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  listingStatsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  listingStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  listingStatText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  listingDurationText: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  emptyGrid: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 44,
    paddingHorizontal: 20,
  },
  emptyGridIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyGridTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  optionsMenuBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  optionsDropdown: {
    position: 'absolute',
    right: 16,
    width: 175,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionsMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  optionsMenuTextDestructive: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.danger,
  },
  blockedStateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 72,
    paddingHorizontal: 28,
  },
  blockedIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  blockedStateTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  blockedStateSubtitle: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 22,
  },
  blockedUnblockBtn: {
    paddingHorizontal: 26,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockedUnblockBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },
});
