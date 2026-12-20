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
import { sanitizeDisplayName, sanitizeListingTitle, sanitizePlainText } from '../../../lib/core/textNormalize';
import { POST_TYPOGRAPHY } from '../../../lib/core/typography';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ProfileTabProps {
  currentSeller: SellerProfile | null;
  myListings: any[];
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

export const ProfileTab: React.FC<ProfileTabProps> = ({
  currentSeller,
  myListings,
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
  const cardWidth = (SCREEN_WIDTH - 28 - 10) / 2;
  const scrollViewRef = useRef<any>(null);
  const [gridY, setGridY] = useState(380);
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
      {/* TOP BAR: Fixed Add/Switch Account (+) Top Left & Settings Menu Top Right */}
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
          <Ionicons name="add" size={30} color={colors.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.profileSettingsGearBtn}
          onPress={() => {
            triggerHaptic();
            onOpenSettings();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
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
                <DefaultUserAvatar size={90} />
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

        {/* 5. POSTS IN TWO/THREE COLUMNS */}
        {myListings.length === 0 ? (
          <View style={styles.profileEmptyPosts}>
            <View style={styles.profileEmptyIconCircle}>
              <Ionicons name="camera-outline" size={34} color={colors.textMuted} />
            </View>
            <Text style={styles.profileEmptyTitle}>No posts yet</Text>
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
          </View>
        ) : (
          <View
            style={styles.profileGridContainer}
            onLayout={(e) => setGridY(e.nativeEvent.layout.y)}
          >
            {myListings.map((item: any) => {
              const isBoostActive = isListingBoostActive(item);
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
                  style={[styles.profileListingCard, { width: cardWidth }]}
                  onPress={() => {
                    triggerHaptic();
                    onOpenListingDetail(item);
                  }}
                  activeOpacity={0.92}
                >
                  {/* Top: Product Image */}
                  <View style={styles.profileListingImageWrap}>
                    <SkeletonImage
                      source={{ uri: thumb }}
                      style={styles.profileListingCardImage}
                      contentFit="cover"
                    />
                    {isVideo ? (
                      <View style={styles.profileGridVideoBadge}>
                        <Ionicons name="play" size={11} color="#FFFFFF" style={{ marginLeft: 1 }} />
                      </View>
                    ) : hasMultiple ? (
                      <View style={styles.profileGridMultiBadge}>
                        <Ionicons name="copy-outline" size={12} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>

                  {/* Card Bottom Body */}
                  <View style={styles.profileListingBody}>
                    {/* Row 1: Name Row */}
                    <Text style={styles.profileListingCardTitle} numberOfLines={1}>
                      {sanitizeListingTitle(item.title, 'Product Item')}
                    </Text>

                    {/* Row 2: Price Row (Subscript TZS Currency) */}
                    <Text style={styles.profileListingCardPrice} numberOfLines={1}>
                      <Text style={styles.profileCardPriceCurrency}>TZS </Text>
                      {formattedPriceNum}
                    </Text>

                    {/* Stats on Bottom Left | Duration on Bottom Right */}
                    <View style={styles.profileCardStatsRow}>
                      <View style={styles.profileCardStatsLeft}>
                        <View style={styles.profileCardStatItem}>
                          <Ionicons
                            name="eye-outline"
                            size={12}
                            color={colors.textPrimary}
                            style={{ marginRight: 3 }}
                          />
                          <Text style={styles.profileCardStatText}>{item.views_count || 0}</Text>
                        </View>

                        <View style={styles.profileCardStatItem}>
                          <Ionicons
                            name="call-outline"
                            size={11}
                            color={colors.textPrimary}
                            style={{ marginRight: 3 }}
                          />
                          <Text style={styles.profileCardStatText}>{item.calls_count || 0}</Text>
                        </View>

                        <View style={styles.profileCardStatItem}>
                          <Ionicons
                            name="bag-handle-outline"
                            size={11}
                            color={colors.textPrimary}
                            style={{ marginRight: 3 }}
                          />
                          <Text style={styles.profileCardStatText}>
                            {item.orders_count || item.texts_count || 0}
                          </Text>
                        </View>
                      </View>

                      {/* Feed-Style Date on Bottom Right (e.g. 6d ago) */}
                      <Text style={styles.profileCardDurationText}>
                        {formatTimeAgo(item.created_at)}
                      </Text>
                    </View>
                  </View>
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
    marginBottom: 16,
  },
  profileAvatarStoryRing: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 2.5,
    borderColor: colors.border,
    padding: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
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
    marginBottom: 6,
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
    gap: 4,
    marginBottom: 16,
  },
  profileCenteredCategoryTag: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  profileCenteredBio: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 14,
    marginBottom: 4,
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
    paddingVertical: 10,
    marginTop: 4,
  },
  profileBigStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  profileBigStatNum: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  profileBigStatLabel: {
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
  profileActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 26,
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
  profileGridContainer: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingBottom: 16,
  },
  profileListingCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: 10,
  },
  profileListingImageWrap: {
    width: '100%',
    aspectRatio: 1.05,
    backgroundColor: colors.iconBg,
    position: 'relative',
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
  profileListingBody: {
    padding: 10,
  },
  profileListingCardTitle: {
    ...POST_TYPOGRAPHY.gridTitle,
    color: colors.textPrimary,
    marginBottom: 3,
  },
  profileListingCardPrice: {
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  profileCardPriceCurrency: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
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
  profileCardStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 5,
    marginTop: 2,
  },
  profileCardStatsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  profileCardDurationText: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  profileCardStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileCardStatText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  profileEmptyPosts: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  profileEmptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  profileEmptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 18,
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
