import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Modal,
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
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizePlainText } from '../../lib/core/textNormalize';
import { supabase } from '../../lib/core/supabase';
import {
  BlockedRelationState,
  blockSeller,
  getCachedBlockedRelation,
  subscribeToBlockChanges,
  unblockSeller,
} from '../../lib/auth/blockService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const visitedProfileCache = new Map<
  string,
  {
    category: string | null;
    bio: string | null;
    followersCount: number;
    followingCount: number;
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
  const [connectionsInitialTab, setConnectionsInitialTab] = useState<'followers' | 'following'>('followers');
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

  const [liveSnapshot, setLiveSnapshot] = useState<{
    sellerId: string;
    followersCount: number;
    followingCount: number;
    category: string | null;
    bio: string | null;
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
      : sellerListings;

  const fetchLiveProfileData = useCallback(async (targetSellerId: string) => {
    try {
      const [sellerRes, listingsRes] = await Promise.all([
        supabase
          .from('sellers')
          .select('*')
          .eq('id', targetSellerId)
          .maybeSingle(),
        supabase
          .from('listings')
          .select(
            '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
          )
          .eq('seller_id', targetSellerId)
          .order('created_at', { ascending: false })
          .limit(80),
      ]);

      if (sellerRes.data) {
        const snapshot = {
          sellerId: targetSellerId,
          followersCount: Math.max(0, Number(sellerRes.data.followers_count ?? 0)),
          followingCount: Math.max(0, Number(sellerRes.data.following_count ?? 0)),
          category: sellerRes.data.category || null,
          bio: sellerRes.data.bio || null,
        };
        visitedProfileCache.set(targetSellerId, {
          category: snapshot.category,
          bio: snapshot.bio,
          followersCount: snapshot.followersCount,
          followingCount: snapshot.followingCount,
        });
        setLiveSnapshot(snapshot);
        setFollowDelta((prev) =>
          prev.sellerId === targetSellerId ? { sellerId: '', delta: 0 } : prev
        );
      }
      if (!listingsRes.error && listingsRes.data) {
        setLiveListingsSnapshot({ sellerId: targetSellerId, items: listingsRes.data });
      }
    } catch {
      // Keep prop-provided listings on transient network error
    }
  }, []);

  // Refresh live counts & full post list silently in background when opened
  useEffect(() => {
    if (!visible || !seller?.id) return;
    fetchLiveProfileData(String(seller.id));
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

  const handleOpenConnections = (tab: 'followers' | 'following') => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setConnectionsInitialTab(tab);
    setConnectionsModalVisible(true);
  };

  const onRefresh = React.useCallback(async () => {
    if (!seller?.id) return;
    setRefreshing(true);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    await fetchLiveProfileData(seller.id);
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
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const phone = seller.phone || seller.whatsapp;
    if (!phone) {
      Alert.alert('Phone Unavailable', 'This seller has not provided a direct phone number.');
      return;
    }
    const cleanPhone = phone.replace(/[^0-9+]/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Error', 'Unable to initiate call on this device.');
    });
  };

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
              onClose();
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
            <View style={styles.profileAvatarWrap}>
              {seller.avatar_url ? (
                <Image source={{ uri: seller.avatar_url }} style={styles.profileAvatarImg} />
              ) : (
                <DefaultUserAvatar size={90} />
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
                <Text style={styles.profileStatNum}>{displayListings.length}</Text>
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

          {/* 5. ACTION BUTTONS: Follow/Following, Call & Suggested Accounts Toggle */}
          {!isMyOwnProfile && (
            <>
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
              <Ionicons name="bag-handle-outline" size={40} color="#94A3B8" style={{ marginBottom: 10 }} />
              <Text style={styles.emptyGridTitle}>No Listings Yet</Text>
              <Text style={styles.emptyGridSub}>This seller hasn't posted any items yet.</Text>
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
                        {item.title || 'Product Item'}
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

        {/* FULL-PAGE FLOW: Followers & Following */}
        <UserConnectionsPage
          inline={true}
          visible={connectionsModalVisible}
          onClose={() => setConnectionsModalVisible(false)}
          initialTab={connectionsInitialTab}
          user={seller}
          isMyOwnProfile={false}
          followedSellerIds={followedSellerIds}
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
              onSelectSeller(selected, connectionsInitialTab);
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
      </View>
    </>
  );

  if (inline) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: colors.bg,
          zIndex: 250,
        }}
      >
        {profileBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (inlineListing) {
          setInlineListing(null);
        } else if (connectionsModalVisible) {
          setConnectionsModalVisible(false);
        } else {
          onClose();
        }
      }}
    >
      {profileBody}
    </Modal>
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
    marginBottom: 12,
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
    fontSize: 13,
    fontWeight: '700',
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
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyGridTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  emptyGridSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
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
