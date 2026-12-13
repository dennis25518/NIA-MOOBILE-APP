import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizePlainText } from '../../lib/core/textNormalize';
import {
  fetchUserFollowers,
  fetchUserFollowing,
  removeFollower,
} from '../../lib/auth/followService';

export interface UserConnectionItem {
  id: string;
  full_name: string;
  avatar_url?: string;
  category?: string;
  location?: string;
  is_verified?: boolean;
  is_mutual?: boolean;
  mutual_text?: string;
}

export interface UserConnectionsPageProps {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'followers' | 'following';
  user: {
    id: string;
    full_name?: string;
    avatar_url?: string;
    followers_count?: number;
    following_count?: number;
    [key: string]: any;
  } | null;
  isMyOwnProfile: boolean;
  followedSellerIds: string[];
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onSelectUser?: (user: any) => void;
  inline?: boolean;
  renderStackedProfile?: (selectedUser: any, onCloseProfile: () => void) => React.ReactNode;
}

export const UserConnectionsPage: React.FC<UserConnectionsPageProps> = ({
  visible,
  onClose,
  initialTab = 'followers',
  user,
  isMyOwnProfile,
  followedSellerIds,
  onToggleFollow,
  onSelectUser,
  inline = false,
  renderStackedProfile,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'followers' | 'following'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [followersList, setFollowersList] = useState<UserConnectionItem[]>([]);
  const [followingList, setFollowingList] = useState<UserConnectionItem[]>([]);
  const [isLoadingConnections, setIsLoadingConnections] = useState(false);
  const [stackedProfileUser, setStackedProfileUser] = useState<any | null>(null);

  // Centered Reusable Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
    visible: boolean;
    title: string;
    message?: string;
    avatarUrl?: string;
    iconName?: any;
    confirmText: string;
    isDestructive: boolean;
    onConfirm: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    isDestructive: true,
    onConfirm: () => {},
  });

  // Sync tab & load real live followers / following from Supabase when modal opens
  useEffect(() => {
    if (!visible) {
      setStackedProfileUser(null);
      return;
    }
    if (visible && user?.id) {
      setStackedProfileUser(null);
      setActiveTab(initialTab);
      setSearchQuery('');
      let mounted = true;
      setIsLoadingConnections(true);
      Promise.all([fetchUserFollowers(user.id), fetchUserFollowing(user.id)])
        .then(([followers, following]) => {
          if (!mounted) return;
          setFollowersList(
            followers.map((s) => ({
              id: s.id,
              full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
              avatar_url: s.avatar_url,
              location: s.location,
              is_verified: Boolean(s.is_verified),
            }))
          );
          setFollowingList(
            following.map((s) => ({
              id: s.id,
              full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
              avatar_url: s.avatar_url,
              location: s.location,
              is_verified: Boolean(s.is_verified),
            }))
          );
        })
        .catch(() => {})
        .finally(() => {
          if (mounted) setIsLoadingConnections(false);
        });
      return () => {
        mounted = false;
      };
    }
  }, [visible, initialTab, user?.id]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const displayName = sanitizeDisplayName(user?.full_name, 'Profile');

  const baseFollowers = followersList;
  const baseFollowing = followingList;

  // Filtered by search query (names and locations)
  const filteredList = useMemo(() => {
    const list = activeTab === 'followers' ? baseFollowers : baseFollowing;
    const clean = sanitizePlainText(searchQuery).toLowerCase();
    if (!clean) return list;
    return list.filter(
      (item) =>
        sanitizePlainText(item.full_name).toLowerCase().includes(clean) ||
        (item.location && item.location.toLowerCase().includes(clean))
    );
  }, [activeTab, baseFollowers, baseFollowing, searchQuery]);

  // Handle Remove Follower on Own Profile using Centered Dialog (live Supabase delete)
  const handleRemoveFollower = (item: UserConnectionItem) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setConfirmDialog({
      visible: true,
      title: 'Remove follower?',
      message: `Nia won't tell ${item.full_name} they were removed from your followers list.`,
      avatarUrl: item.avatar_url,
      confirmText: 'Remove',
      isDestructive: true,
      onConfirm: () => {
        setFollowersList((prev) => prev.filter((f) => f.id !== item.id));
        if (user?.id) {
          removeFollower(user.id, item.id).catch(() => {});
        }
        setConfirmDialog((d) => ({ ...d, visible: false }));
      },
    });
  };

  // Handle Follow / Unfollow Toggle using Centered Dialog
  const handleFollowToggle = (item: UserConnectionItem) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    const isCurrentlyFollowing = followedSellerIds.includes(item.id);

    if (isCurrentlyFollowing) {
      setConfirmDialog({
        visible: true,
        title: `Unfollow ${item.full_name}?`,
        message: 'Their product listings will no longer appear in your following feed.',
        avatarUrl: item.avatar_url,
        confirmText: 'Unfollow',
        isDestructive: true,
        onConfirm: () => {
          onToggleFollow(item.id, item.full_name);
          setConfirmDialog((d) => ({ ...d, visible: false }));
        },
      });
    } else {
      onToggleFollow(item.id, item.full_name);
    }
  };

  const handleUserClick = (item: UserConnectionItem) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    if (renderStackedProfile) {
      setStackedProfileUser(item);
      return;
    }
    if (onSelectUser) {
      onSelectUser(item);
    }
  };

  if (inline && !visible) return null;

  const pageBody = (
      <View
        style={[
          styles.container,
          { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 44 : 12) },
        ]}
      >
        {/* TOP NAVIGATION BAR: Back Button on Left | User's Name at Center | Right Spacer */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              triggerHaptic();
              onClose();
            }}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>

          <Text style={styles.topBarTitle} numberOfLines={1}>
            {displayName}
          </Text>

          {/* Symmetrical Spacer */}
          <View style={{ width: 40 }} />
        </View>

        {/* DUAL TAB BAR: Followers | Following with Instagram Active Underline */}
        <View style={styles.tabsRow}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'followers' && styles.tabButtonActive]}
            onPress={() => {
              triggerHaptic();
              setActiveTab('followers');
            }}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.tabButtonText,
                activeTab === 'followers' && styles.tabButtonTextActive,
              ]}
            >
              {baseFollowers.length} Followers
            </Text>
            {activeTab === 'followers' && <View style={styles.activeUnderline} />}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'following' && styles.tabButtonActive]}
            onPress={() => {
              triggerHaptic();
              setActiveTab('following');
            }}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.tabButtonText,
                activeTab === 'following' && styles.tabButtonTextActive,
              ]}
            >
              {baseFollowing.length} Following
            </Text>
            {activeTab === 'following' && <View style={styles.activeUnderline} />}
          </TouchableOpacity>
        </View>

        {/* SEARCH INPUT BAR */}
        <View style={styles.searchBarContainer}>
          <View style={styles.searchInputWrap}>
            <Ionicons name="search" size={17} color="#94A3B8" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={`Search ${activeTab}...`}
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
            />
            {searchQuery.length > 0 && Platform.OS !== 'ios' && (
              <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* CONNECTIONS LIST */}
        <FlatList
          data={filteredList}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: insets.bottom + 20 },
          ]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            isLoadingConnections ? (
              <View style={styles.emptyStateContainer}>
                <ActivityIndicator size="small" color={colors.textPrimary} />
                <Text style={[styles.emptySubtitle, { marginTop: 12 }]}>
                  Loading {activeTab}...
                </Text>
              </View>
            ) : (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons
                  name={activeTab === 'followers' ? 'people-outline' : 'person-add-outline'}
                  size={36}
                  color="#94A3B8"
                />
              </View>
              <Text style={styles.emptyTitle}>
                {searchQuery.trim()
                  ? 'No Results Found'
                  : activeTab === 'followers'
                  ? 'No Followers Yet'
                  : 'Not Following Anyone Yet'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery.trim()
                  ? `No accounts matching "${searchQuery}"`
                  : activeTab === 'followers'
                  ? 'When people follow this profile, they will appear here.'
                  : 'Explore the marketplace feed to find merchants and creators to follow.'}
              </Text>
            </View>
            )
          }
          renderItem={({ item }) => {
            const isFollowingThisUser = followedSellerIds.includes(item.id);
            const isOwnItem = user?.id === item.id;

            return (
              <View style={styles.userRow}>
                {/* User Avatar with Initials Fallback - Clickable to open profile */}
                <TouchableOpacity
                  style={styles.avatarWrap}
                  activeOpacity={0.8}
                  onPress={() => handleUserClick(item)}
                >
                  {item.avatar_url ? (
                    <Image source={{ uri: item.avatar_url }} style={styles.avatarImg} contentFit="cover" />
                  ) : (
                    <DefaultUserAvatar size={50} />
                  )}
                </TouchableOpacity>

                {/* User Details (Clean Name Only with Verified Badge) - Clickable to open profile */}
                <TouchableOpacity
                  style={styles.userInfoCol}
                  activeOpacity={0.8}
                  onPress={() => handleUserClick(item)}
                >
                  <View style={styles.userNameRow}>
                    <Text style={styles.userNameText} numberOfLines={1}>
                      {sanitizeDisplayName(item.full_name, 'Nia Member')}
                    </Text>
                    {item.is_verified && (
                      <Ionicons
                        name="checkmark-circle"
                        size={15}
                        color={colors.textPrimary}
                        style={{ marginLeft: 4 }}
                      />
                    )}
                  </View>
                </TouchableOpacity>

                {/* ACTION BUTTON BASED ON DUAL-STATE ARCHITECTURE */}
                {!isOwnItem && (
                  <View style={styles.actionBtnWrap}>
                    {isMyOwnProfile && activeTab === 'followers' ? (
                      /* STATE A: Remove button on my own followers list */
                      <TouchableOpacity
                        style={styles.removeBtn}
                        onPress={() => handleRemoveFollower(item)}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.removeBtnText}>Remove</Text>
                      </TouchableOpacity>
                    ) : (
                      /* STATE B & Following tab: Standard Follow / Following button reflecting viewer's relation */
                      <TouchableOpacity
                        style={[
                          styles.followBtn,
                          isFollowingThisUser ? styles.followingBtnActive : styles.followBtnPrimary,
                        ]}
                        onPress={() => handleFollowToggle(item)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.followBtnText,
                            isFollowingThisUser
                              ? styles.followingBtnTextActive
                              : styles.followBtnTextPrimary,
                          ]}
                        >
                          {isFollowingThisUser ? 'Following' : 'Follow'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          }}
        />

        {/* REUSABLE CENTERED CONFIRMATION DIALOG (Unfollow, Remove Follower, Logout) */}
        <CenteredConfirmDialog
          inline={true}
          visible={confirmDialog.visible}
          title={confirmDialog.title}
          message={confirmDialog.message}
          avatarUrl={confirmDialog.avatarUrl}
          iconName={confirmDialog.iconName}
          confirmText={confirmDialog.confirmText}
          cancelText="Cancel"
          isDestructive={confirmDialog.isDestructive}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog((d) => ({ ...d, visible: false }))}
        />

        {/* IN-FLOW STACKED ACCOUNT PROFILE (Stays on top of Followers/Following with zero modal flicker) */}
        {stackedProfileUser && renderStackedProfile
          ? renderStackedProfile(stackedProfileUser, () => setStackedProfileUser(null))
          : null}
      </View>
  );

  if (inline) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          backgroundColor: colors.bg,
          zIndex: 260,
        }}
      >
        <StatusBar style={colors.statusBar} />
        {pageBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (stackedProfileUser) {
          setStackedProfileUser(null);
        } else {
          onClose();
        }
      }}
    >
      <StatusBar style={colors.statusBar} />
      {pageBody}
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },

  /* Top Navigation Bar */
  topBar: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    maxWidth: '70%',
    letterSpacing: -0.3,
  },

  /* Dual Tabs */
  tabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabButtonActive: {},
  tabButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  tabButtonTextActive: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  activeUnderline: {
    position: 'absolute',
    bottom: -1,
    left: 24,
    right: 24,
    height: 2.5,
    backgroundColor: colors.textPrimary,
    borderRadius: 2,
  },

  /* Search Input */
  searchBarContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.bg,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 38,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '500',
    padding: 0,
  },

  /* Connections List */
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  avatarWrap: {
    width: 50,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    marginRight: 12,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPlaceholderText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.primaryText,
  },
  userInfoCol: {
    flex: 1,
    justifyContent: 'center',
    marginRight: 8,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userNameText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  categoryText: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  mutualText: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },

  /* Action Buttons */
  actionBtnWrap: {
    minWidth: 92,
    alignItems: 'flex-end',
  },
  followBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 90,
  },
  followBtnText: {
    fontSize: 13,
  },
  followBtnPrimary: {
    backgroundColor: colors.primaryBg,
  },
  followBtnTextPrimary: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '700',
  },
  followingBtnActive: {
    backgroundColor: colors.secondaryBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  followingBtnTextActive: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  removeBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 84,
  },
  removeBtnText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },

  /* Empty State */
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 28,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
});
