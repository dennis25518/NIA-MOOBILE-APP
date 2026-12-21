import React, { useState, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../../types/marketplace';
import { SkeletonImage } from '../../common/SkeletonImage';
import { DefaultUserAvatar } from '../../common/DefaultUserAvatar';
import { ProfileSkeleton } from '../../skeletons/ProfileSkeleton';
import { UserConnectionsPage } from '../../profile/UserConnectionsPage';
import { PublicProfileModal } from '../../profile/PublicProfileModal';
import { StoryViewerModal, StoryItem } from '../../feed/StoryViewerModal';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizePlainText } from '../../../lib/core/textNormalize';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ProfileTabProps {
  currentSeller: SellerProfile | null;
  myListings: any[];
  savedListings?: any[];
  followedSellerIds: string[];
  loading?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  isPagerDragging?: boolean;
  onOpenEditProfile: () => void;
  onOpenSettings: () => void;
  onOpenAnalytics: () => void;
  onOpenPostModal: () => void;
  onOpenListingDetail: (item: any) => void;
  isListingBoostActive: (item: any) => boolean;
  onScroll?: (e: any) => void;
  onToggleFollow?: (sellerId: string, sellerName?: string) => void;
  onSelectSeller?: (seller: any, fromTab?: 'followers' | 'following') => void;
  restoreConnectionsTab?: 'followers' | 'following' | null;
  userStories?: StoryItem[];
  onPublishStory?: (story: StoryItem) => void;
  onDeleteStory?: (storyId: string) => void;
  onOpenCreateStoryCamera?: () => void;
  allListings?: any[];
  allSellers?: SellerProfile[];
  onOpenConnections?: (tab: 'followers' | 'following') => void;
  onOpenAccountSwitcher?: () => void;
  savedAccountsCount?: number;
  renderInlineListingDetail?: (listing: any, onCloseDetail: () => void) => React.ReactNode;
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

export const ProfileTab: React.FC<ProfileTabProps> = ({
  currentSeller,
  myListings,
  savedListings = [],
  followedSellerIds,
  loading = false,
  refreshing: externalRefreshing,
  onRefresh: onExternalRefresh,
  isPagerDragging = false,
  onOpenEditProfile,
  onOpenSettings,
  onOpenAnalytics,
  onOpenPostModal,
  onOpenListingDetail,
  isListingBoostActive,
  onScroll,
  onToggleFollow,
  onSelectSeller,
  restoreConnectionsTab,
  userStories = [],
  onPublishStory,
  onDeleteStory,
  onOpenCreateStoryCamera,
  allListings = [],
  allSellers = [],
  onOpenConnections,
  onOpenAccountSwitcher,
  renderInlineListingDetail,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const GRID_GAP = 1.5;
  const tileWidth = (SCREEN_WIDTH - GRID_GAP * 2) / 3;
  const scrollViewRef = useRef<any>(null);
  const [gridY, setGridY] = useState(340);
  const [activeContentTab, setActiveContentTab] = useState<'all' | 'videos' | 'sold' | 'saved'>('all');
  const [connectionsModalVisible, setConnectionsModalVisible] = useState(false);
  const [showStoryViewer, setShowStoryViewer] = useState(false);
  const hasActiveStory = userStories.length > 0;
  const [connectionsInitialTab, setConnectionsInitialTab] = useState<'followers' | 'following'>('followers');

  // Restore connections page when navigating back from visited profile
  React.useEffect(() => {
    if (restoreConnectionsTab) {
      setConnectionsInitialTab(restoreConnectionsTab);
      setConnectionsModalVisible(true);
    }
  }, [restoreConnectionsTab]);

  const [localRefreshing, setLocalRefreshing] = useState(false);
  const isRefreshing = onExternalRefresh ? Boolean(externalRefreshing) : localRefreshing;

  const totalFollowers = Math.max(0, Number(currentSeller?.followers_count ?? 0));
  const totalFollowing = Math.max(
    followedSellerIds.length,
    Number(currentSeller?.following_count ?? 0)
  );

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(style);
  };

  const handleScrollToPosts = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    scrollViewRef.current?.scrollTo({ y: Math.max(0, gridY - 10), animated: true });
  };

  const filteredListings = useMemo(() => {
    if (activeContentTab === 'videos') {
      return myListings.filter(
        (item) => item.media_type === 'video' || Boolean(item.video_url)
      );
    }
    if (activeContentTab === 'sold') {
      return myListings.filter((item) => item.status === 'sold');
    }
    if (activeContentTab === 'saved') {
      return savedListings;
    }
    return myListings;
  }, [myListings, savedListings, activeContentTab]);

  const handleOpenConnections = (tab: 'followers' | 'following') => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    if (onOpenConnections) {
      onOpenConnections(tab);
      return;
    }
    setConnectionsInitialTab(tab);
    setConnectionsModalVisible(true);
  };

  const handleRefresh = React.useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    if (onExternalRefresh) {
      onExternalRefresh();
      return;
    }
    setLocalRefreshing(true);
    setTimeout(() => {
      setLocalRefreshing(false);
      triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    }, 500);
  }, [onExternalRefresh]);

  if (loading && !currentSeller) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ProfileSkeleton />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* TOP BAR: Switch Account Top Left & Settings Menu Top Right */}
      <View style={styles.profileTopBar}>
        <TouchableOpacity
          style={styles.profileSettingsGearBtn}
          onPress={() => {
            triggerHaptic();
            onOpenAccountSwitcher?.();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Switch or add account"
        >
          <Ionicons name="swap-vertical" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.profileSettingsGearBtn}
          onPress={() => {
            triggerHaptic();
            onOpenSettings();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Open settings"
        >
          <Ionicons name="menu" size={28} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={[
          styles.profileScrollContent,
          { paddingTop: 2, paddingBottom: 110 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!isPagerDragging}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textPrimary}
            colors={[colors.textPrimary]}
          />
        }
      >

        {/* CENTERED PROFILE SECTION */}
        <View style={styles.profileCenterSection}>
          {/* 1. Centered Profile Image with Round Story Strip */}
          <TouchableOpacity
            onPress={() => {
              triggerHaptic();
              if (hasActiveStory) {
                setShowStoryViewer(true);
              } else {
                onOpenCreateStoryCamera?.();
              }
            }}
            activeOpacity={0.85}
            style={[
              styles.profileAvatarStoryRing,
              hasActiveStory && styles.profileAvatarStoryRingActive,
            ]}
          >
            <View style={styles.profileCenteredAvatarWrap}>
              {currentSeller?.avatar_url ? (
                <Image source={{ uri: currentSeller.avatar_url }} style={styles.profileCenteredAvatarImg} />
              ) : (
                <DefaultUserAvatar size={78} />
              )}
            </View>
          </TouchableOpacity>

          {/* 2. Name Below It */}
          <View style={styles.profileCenteredNameRow}>
            <Text style={styles.profileCenteredName} numberOfLines={1}>
              {sanitizeDisplayName(currentSeller?.full_name, 'Nia Seller')}
            </Text>
            {Boolean(currentSeller?.is_verified) && (
              <Image
                source={require('../../../assets/black-badge.png')}
                style={styles.detailVerifiedBadge}
                contentFit="contain"
                tintColor={colors.logoTint}
              />
            )}
          </View>

          {/* 3. Category, Bio & Compact Location + Joined */}
          <View style={styles.profileCenteredMetaContainer}>
            {Boolean(currentSeller?.category) && (
              <Text style={styles.profileCenteredCategoryTag} numberOfLines={1}>
                {currentSeller?.category}
              </Text>
            )}

            {Boolean(currentSeller?.bio) && (
              <Text style={styles.profileCenteredBio} numberOfLines={3}>
                {sanitizePlainText(currentSeller?.bio)}
              </Text>
            )}

            <View style={styles.profileCenteredCompactMetaRow}>
              <View style={styles.profileCenteredMetaRow}>
                <Ionicons name="location-sharp" size={13} color={colors.textSecondary} style={{ marginRight: 3 }} />
                <Text style={styles.profileCenteredMetaText} numberOfLines={1}>
                  {currentSeller?.location || 'Dar es Salaam, Tanzania'}
                </Text>
              </View>
            </View>
          </View>

          {/* 4. Stats Below It (Clickable with full page flow and scroll snap) */}
          <View style={styles.profileBigStatsRow}>
            <TouchableOpacity
              style={styles.profileBigStatItem}
              onPress={handleScrollToPosts}
              activeOpacity={0.7}
            >
              <Text style={styles.profileBigStatNum}>{myListings.length}</Text>
              <Text style={styles.profileBigStatLabel}>posts</Text>
            </TouchableOpacity>

            <View style={styles.profileStatDivider} />

            <TouchableOpacity
              style={styles.profileBigStatItem}
              onPress={() => handleOpenConnections('followers')}
              activeOpacity={0.7}
            >
              <Text style={styles.profileBigStatNum}>
                {totalFollowers.toLocaleString('en-US')}
              </Text>
              <Text style={styles.profileBigStatLabel}>followers</Text>
            </TouchableOpacity>

            <View style={styles.profileStatDivider} />

            <TouchableOpacity
              style={styles.profileBigStatItem}
              onPress={() => handleOpenConnections('following')}
              activeOpacity={0.7}
            >
              <Text style={styles.profileBigStatNum}>
                {totalFollowing.toLocaleString('en-US')}
              </Text>
              <Text style={styles.profileBigStatLabel}>following</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 5. ACTION BUTTONS: Edit profile & Analytics */}
        <View style={styles.profileActionsRow}>
          <TouchableOpacity
            style={styles.profileActionBtn}
            onPress={onOpenEditProfile}
            activeOpacity={0.8}
          >
            <Text style={styles.profileActionBtnText}>Edit profile</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.profileActionBtn}
            onPress={() => {
              triggerHaptic();
              onOpenAnalytics();
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.profileActionBtnText}>Analytics</Text>
          </TouchableOpacity>
        </View>

        {/* 6. SLIM CONTENT TAB BAR (All Posts | Videos | Sold | Saved) */}
        <View
          style={styles.profileContentTabsRow}
          onLayout={(e) => setGridY(e.nativeEvent.layout.y)}
        >
          {(
            [
              {
                key: 'all',
                activeIcon: 'grid',
                inactiveIcon: 'grid-outline',
                label: 'All posts',
              },
              {
                key: 'videos',
                activeIcon: 'play-circle',
                inactiveIcon: 'play-circle-outline',
                label: 'Videos',
              },
              {
                key: 'sold',
                activeIcon: 'checkmark-done',
                inactiveIcon: 'checkmark-done-outline',
                label: 'Sold items',
              },
              {
                key: 'saved',
                activeIcon: 'bookmark',
                inactiveIcon: 'bookmark-outline',
                label: 'Saved items',
              },
            ] as const
          ).map((tab) => {
            const isActive = activeContentTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.profileContentTabBtn, isActive && styles.profileContentTabBtnActive]}
                onPress={() => {
                  triggerHaptic();
                  setActiveContentTab(tab.key);
                }}
                activeOpacity={0.75}
                accessibilityLabel={tab.label}
              >
                <Ionicons
                  name={isActive ? tab.activeIcon : tab.inactiveIcon}
                  size={22}
                  color={isActive ? colors.textPrimary : colors.textMuted}
                />
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 7. EDGE-TO-EDGE 3-COLUMN VISUAL GRID */}
        {filteredListings.length === 0 ? (
          <View style={styles.profileEmptyPosts}>
            <Ionicons
              name={
                activeContentTab === 'videos'
                  ? 'videocam-outline'
                  : activeContentTab === 'sold'
                  ? 'checkmark-done-outline'
                  : activeContentTab === 'saved'
                  ? 'bookmark-outline'
                  : 'camera-outline'
              }
              size={38}
              color={colors.textMuted}
              style={{ marginBottom: 12 }}
            />
            <Text style={styles.profileEmptyTitle}>
              {activeContentTab === 'videos'
                ? 'No videos yet'
                : activeContentTab === 'sold'
                ? 'No sold items yet'
                : activeContentTab === 'saved'
                ? 'No saved items yet'
                : 'No posts yet'}
            </Text>
            {activeContentTab === 'saved' && (
              <Text style={styles.profileEmptySubtitle}>
                Tap Save on any video or listing to find it here later.
              </Text>
            )}
            {activeContentTab === 'all' && (
              <TouchableOpacity
                style={styles.profileCreatePostBtn}
                onPress={() => {
                  triggerHaptic();
                  onOpenPostModal();
                }}
                activeOpacity={0.85}
              >
                <Ionicons name="add" size={16} color={colors.primaryText} style={{ marginRight: 5 }} />
                <Text style={styles.profileCreatePostBtnText}>Start Posting</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.profileGridContainer}>
            {filteredListings.map((item: any) => {
              const isSold = item.status === 'sold';
              const isVideo = item.media_type === 'video' || Boolean(item.video_url);
              const thumb =
                item.thumbnail_url ||
                (Array.isArray(item.images) && item.images[0]
                  ? item.images[0]
                  : item.image_url ||
                    'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp');
              const hasMultiple = Array.isArray(item.images) && item.images.length > 1;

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
                  style={[styles.profileGridTile, { width: tileWidth }]}
                  onPress={() => {
                    triggerHaptic();
                    onOpenListingDetail(item);
                  }}
                  activeOpacity={0.88}
                >
                  <SkeletonImage
                    source={{ uri: thumb }}
                    style={styles.profileListingCardImage}
                    contentFit="cover"
                  />

                  {isVideo ? (
                    <View style={styles.profileGridVideoBadge}>
                      <Ionicons name="play" size={12} color="#FFFFFF" style={{ marginLeft: 1 }} />
                    </View>
                  ) : hasMultiple ? (
                    <View style={styles.profileGridMultiBadge}>
                      <Ionicons name="copy-outline" size={12} color="#FFFFFF" />
                    </View>
                  ) : null}

                  <View style={styles.profileGridPricePill}>
                    <Text style={styles.profileGridPriceText} numberOfLines={1}>
                      TZS {formattedPriceNum}
                    </Text>
                  </View>

                  {isSold && (
                    <View style={styles.profileGridSoldOverlay}>
                      <View style={styles.profileGridSoldPill}>
                        <Text style={styles.profileGridSoldText}>SOLD</Text>
                      </View>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* FULL-PAGE FLOW: Followers & Following (fallback if not hoisted to root) */}
      {!onOpenConnections && (
        <UserConnectionsPage
          visible={connectionsModalVisible}
          onClose={() => setConnectionsModalVisible(false)}
          initialTab={connectionsInitialTab}
          user={currentSeller}
          isMyOwnProfile={true}
          followedSellerIds={followedSellerIds}
          onToggleFollow={onToggleFollow || (() => {})}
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
              onToggleFollow={onToggleFollow || (() => {})}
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
      )}

      {/* PROFILE STORY VIEWER */}
      <StoryViewerModal
        visible={showStoryViewer}
        stories={userStories}
        initialIndex={0}
        onClose={() => setShowStoryViewer(false)}
        onOpenListing={(listing) => onOpenListingDetail(listing)}
        onAddStory={() => {
          onOpenCreateStoryCamera?.();
        }}
        currentSeller={currentSeller}
        sellerListings={myListings}
        onStoryCreated={(story) => onPublishStory?.(story)}
        onStoryDeleted={(storyId) => onDeleteStory?.(storyId)}
        onOpenSellerProfile={(seller) => onSelectSeller?.(seller)}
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
            onToggleFollow={onToggleFollow || (() => {})}
            onOpenListingDetail={onOpenListingDetail}
            renderInlineListingDetail={renderInlineListingDetail}
          />
        )}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  profileScrollContent: {
    backgroundColor: colors.bg,
  },
  profileTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 4,
    backgroundColor: colors.bg,
  },
  profileSettingsGearBtn: {
    padding: 6,
  },
  profileCenterSection: {
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  profileAvatarStoryRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2.5,
    borderColor: colors.border,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  profileAvatarStoryRingActive: {
    borderColor: colors.outlineStroke,
  },
  profileCenteredAvatarWrap: {
    width: '100%',
    height: '100%',
    borderRadius: 45,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profileCenteredAvatarImg: {
    width: '100%',
    height: '100%',
  },
  profileCenteredAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBg,
  },
  profileCenteredAvatarPlaceholderText: {
    fontSize: 34,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  profileCenteredNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  profileCenteredName: {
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
  profileCenteredMetaContainer: {
    alignItems: 'center',
    gap: 3,
    marginBottom: 10,
  },
  profileCenteredCategoryTag: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
    marginBottom: 1,
  },
  profileCenteredBio: {
    fontSize: 13.5,
    fontWeight: '400',
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 18,
    marginBottom: 2,
  },
  profileCenteredCompactMetaRow: {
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
  profileCenteredMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileCenteredMetaText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  profileBigStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    paddingVertical: 8,
    marginTop: 2,
  },
  profileBigStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  profileBigStatNum: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  profileBigStatLabel: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 2,
  },
  profileStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },
  profileActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 14,
  },
  profileActionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileActionBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  profileContentTabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  profileContentTabBtn: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  profileContentTabBtnActive: {
    borderBottomColor: colors.textPrimary,
  },
  profileGridContainer: {
    paddingHorizontal: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 1.5,
    rowGap: 1.5,
    paddingBottom: 24,
  },
  profileGridTile: {
    aspectRatio: 0.8,
    backgroundColor: colors.surface,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 0,
  },
  profileListingCardImage: {
    width: '100%',
    height: '100%',
  },
  profileGridMultiBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    borderRadius: 4,
    padding: 3,
  },
  profileGridVideoBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileGridPricePill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    maxWidth: '90%',
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  profileGridPriceText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  profileGridSoldOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileGridSoldPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  profileGridSoldText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  profileCardBoostBtn: {
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  profileCardBoostBtnActive: {
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.8,
    borderColor: colors.outlineStroke,
  },
  profileCardBoostBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryText,
  },
  profileCardBoostBtnTextActive: {
    color: colors.secondaryText,
  },
  profileEmptyPosts: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  profileEmptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  profileEmptySubtitle: {
    fontSize: 13.5,
    fontWeight: '400',
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 260,
    marginBottom: 12,
  },
  profileCreatePostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  profileCreatePostBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryText,
  },
});
