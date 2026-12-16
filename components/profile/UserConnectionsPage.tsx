import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ScrollView,
  Platform,
  ActivityIndicator,
  LayoutAnimation,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { VoiceCallModalPortal } from '../../lib/calls/voiceCallContext';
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
  initialTab?: 'mutual' | 'followers' | 'following';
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
  allSellers?: any[];
  currentSellerId?: string | null;
  blockedIds?: string[];
  initialMutualCount?: number;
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
  allSellers = [],
  currentSellerId = null,
  blockedIds = [],
  initialMutualCount = 0,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'mutual' | 'followers' | 'following'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [followersList, setFollowersList] = useState<UserConnectionItem[]>([]);
  const [followingList, setFollowingList] = useState<UserConnectionItem[]>([]);
  const [isLoadingConnections, setIsLoadingConnections] = useState(false);
  const [stackedProfileUser, setStackedProfileUser] = useState<any | null>(null);
  const [mutualExpanded, setMutualExpanded] = useState(false);
  const [dismissedSuggestedIds, setDismissedSuggestedIds] = useState<string[]>([]);
  const [sessionFollowedSuggestedIds, setSessionFollowedSuggestedIds] = useState<string[]>([]);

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

  const [isMounted, setIsMounted] = useState(visible);
  const slideAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const stackedProfileUserRef = useRef(stackedProfileUser);
  stackedProfileUserRef.current = stackedProfileUser;
  const confirmDialogVisibleRef = useRef(false);
  confirmDialogVisibleRef.current = confirmDialog.visible;

  useEffect(() => {
    if (!inline) {
      setIsMounted(visible);
      return;
    }
    if (visible) {
      setIsMounted(true);
      slideAnim.stopAnimation();
      slideAnim.setValue(0);
      Animated.timing(slideAnim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (isMounted) {
      Keyboard.dismiss();
      slideAnim.stopAnimation();
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          setStackedProfileUser(null);
          setMutualExpanded(false);
          setDismissedSuggestedIds([]);
          setSessionFollowedSuggestedIds([]);
        }
      });
    }
  }, [inline, visible, slideAnim, isMounted]);

  useEffect(() => {
    if (!inline || !visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmDialogVisibleRef.current) {
        setConfirmDialog((prev) => ({ ...prev, visible: false }));
        return true;
      }
      if (stackedProfileUserRef.current) {
        setStackedProfileUser(null);
        return true;
      }
      Keyboard.dismiss();
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [inline, visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        inline &&
        !stackedProfileUserRef.current &&
        !confirmDialogVisibleRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        slideAnim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          Keyboard.dismiss();
          try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          } catch {}
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              setStackedProfileUser(null);
              setMutualExpanded(false);
              setDismissedSuggestedIds([]);
              setSessionFollowedSuggestedIds([]);
              onCloseRef.current();
            }
          });
        } else {
          Animated.timing(slideAnim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(slideAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  // Sync tab & load real live followers / following from Supabase when modal opens
  useEffect(() => {
    if (!visible) {
      if (!inline) {
        setStackedProfileUser(null);
        setMutualExpanded(false);
        setDismissedSuggestedIds([]);
        setSessionFollowedSuggestedIds([]);
      }
      return;
    }
    if (visible && user?.id) {
      setStackedProfileUser(null);
      setMutualExpanded(false);
      setDismissedSuggestedIds([]);
      setSessionFollowedSuggestedIds([]);
      setActiveTab(initialTab);
      setSearchQuery('');
      let mounted = true;
      setIsLoadingConnections(true);
      const blockedSet = new Set((blockedIds || []).map(String));
      Promise.all([fetchUserFollowers(user.id), fetchUserFollowing(user.id)])
        .then(([followers, following]) => {
          if (!mounted) return;
          const mappedFollowers: UserConnectionItem[] = followers
            .filter((s) => !blockedSet.has(String(s.id)))
            .map((s) => ({
              id: String(s.id),
              full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
              avatar_url: s.avatar_url,
              location: s.location,
              is_verified: Boolean(s.is_verified),
            }));
          if (!isMyOwnProfile && followedSellerIds.length > 0) {
            const followedSet = new Set(followedSellerIds.map(String));
            const mutuals: UserConnectionItem[] = [];
            const others: UserConnectionItem[] = [];
            for (const item of mappedFollowers) {
              if (followedSet.has(String(item.id))) {
                mutuals.push(item);
              } else {
                others.push(item);
              }
            }
            setFollowersList([...mutuals, ...others]);
          } else {
            setFollowersList(mappedFollowers);
          }
          setFollowingList(
            following
              .filter((s) => !blockedSet.has(String(s.id)))
              .map((s) => ({
                id: String(s.id),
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

  const mutualFollowersList = useMemo(() => {
    if (isMyOwnProfile || followedSellerIds.length === 0) return [];
    const followedSet = new Set(followedSellerIds.map(String));
    const blockedSet = new Set((blockedIds || []).map(String));
    const targetId = user?.id ? String(user.id) : '';
    const meId = currentSellerId ? String(currentSellerId) : '';

    return baseFollowers
      .filter((item) => {
        const sid = String(item.id);
        return (
          followedSet.has(sid) &&
          sid !== targetId &&
          sid !== meId &&
          !blockedSet.has(sid)
        );
      })
      .sort((a, b) => {
        const aAvatar = a.avatar_url ? 1 : 0;
        const bAvatar = b.avatar_url ? 1 : 0;
        if (aAvatar !== bAvatar) return bAvatar - aAvatar;
        const aVer = a.is_verified ? 1 : 0;
        const bVer = b.is_verified ? 1 : 0;
        return bVer - aVer;
      });
  }, [isMyOwnProfile, baseFollowers, followedSellerIds, blockedIds, user?.id, currentSellerId]);

  const showMutualTab =
    !isMyOwnProfile &&
    (mutualFollowersList.length > 0 ||
      (isLoadingConnections && initialMutualCount > 0 && initialTab === 'mutual'));

  const mutualDisplayCount =
    mutualFollowersList.length > 0 ? mutualFollowersList.length : initialMutualCount;

  useEffect(() => {
    if (!isLoadingConnections && activeTab === 'mutual' && mutualFollowersList.length === 0) {
      setActiveTab('followers');
    }
  }, [isLoadingConnections, activeTab, mutualFollowersList.length]);

  const suggestedForYouList = useMemo(() => {
    if (isMyOwnProfile) return [];
    const followedSet = new Set(followedSellerIds.map(String));
    const sessionFollowedSet = new Set(sessionFollowedSuggestedIds.map(String));
    const dismissedSet = new Set(dismissedSuggestedIds.map(String));
    const blockedSet = new Set((blockedIds || []).map(String));
    const targetId = user?.id ? String(user.id) : '';
    const meId = currentSellerId ? String(currentSellerId) : '';
    const targetHub = String(user?.location || '').split(',')[0].toLowerCase().trim();

    const poolMap = new Map<string, { item: UserConnectionItem; score: number }>();

    const consider = (raw: any, followsThisProfile: boolean) => {
      const sid = String(raw?.id || '');
      if (
        !sid ||
        sid === targetId ||
        sid === meId ||
        blockedSet.has(sid) ||
        dismissedSet.has(sid)
      ) {
        return;
      }
      if (followedSet.has(sid) && !sessionFollowedSet.has(sid)) {
        return;
      }
      const loc = String(raw?.location || '');
      const hub = loc.split(',')[0].toLowerCase().trim();
      let score = 0;
      if (followsThisProfile) score += 4;
      if (targetHub && hub && hub === targetHub) score += 2;
      if (raw?.avatar_url) score += 2;
      if (raw?.is_verified) score += 1;

      const existing = poolMap.get(sid);
      if (!existing || score > existing.score) {
        poolMap.set(sid, {
          score,
          item: {
            id: sid,
            full_name: sanitizeDisplayName(raw?.full_name, 'Nia Member'),
            avatar_url: raw?.avatar_url || undefined,
            location: loc || undefined,
            is_verified: Boolean(raw?.is_verified),
          },
        });
      }
    };

    for (const f of baseFollowers) {
      consider(f, true);
    }
    for (const s of allSellers) {
      consider(s, false);
    }

    return Array.from(poolMap.values())
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item)
      .slice(0, 15);
  }, [
    isMyOwnProfile,
    baseFollowers,
    allSellers,
    followedSellerIds,
    sessionFollowedSuggestedIds,
    dismissedSuggestedIds,
    blockedIds,
    user?.id,
    user?.location,
    currentSellerId,
  ]);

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

  if (inline && !isMounted) return null;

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
              Keyboard.dismiss();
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

        {/* TABS BAR: [Mutual] | Followers | Following with Active Underline */}
        <View style={styles.tabsRow}>
          {showMutualTab && (
            <TouchableOpacity
              style={[styles.tabButton, activeTab === 'mutual' && styles.tabButtonActive]}
              onPress={() => {
                triggerHaptic();
                setActiveTab('mutual');
              }}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.tabButtonText,
                  showMutualTab && styles.tabButtonTextCompact,
                  activeTab === 'mutual' && styles.tabButtonTextActive,
                ]}
                numberOfLines={1}
              >
                {mutualDisplayCount} mutual
              </Text>
              {activeTab === 'mutual' && (
                <View style={[styles.activeUnderline, styles.activeUnderlineCompact]} />
              )}
            </TouchableOpacity>
          )}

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
                showMutualTab && styles.tabButtonTextCompact,
                activeTab === 'followers' && styles.tabButtonTextActive,
              ]}
              numberOfLines={1}
            >
              {baseFollowers.length} {showMutualTab ? 'followers' : 'Followers'}
            </Text>
            {activeTab === 'followers' && (
              <View
                style={[
                  styles.activeUnderline,
                  showMutualTab && styles.activeUnderlineCompact,
                ]}
              />
            )}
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
                showMutualTab && styles.tabButtonTextCompact,
                activeTab === 'following' && styles.tabButtonTextActive,
              ]}
              numberOfLines={1}
            >
              {baseFollowing.length} {showMutualTab ? 'following' : 'Following'}
            </Text>
            {activeTab === 'following' && (
              <View
                style={[
                  styles.activeUnderline,
                  showMutualTab && styles.activeUnderlineCompact,
                ]}
              />
            )}
          </TouchableOpacity>
        </View>

        {/* SEARCH INPUT BAR (Hidden on Mutual tab so Followed by sits cleanly at top) */}
        {activeTab !== 'mutual' && (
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
        )}

        {/* CONTENT: TWO-SECTION MUTUAL VIEW OR SEARCHABLE FLATLIST */}
        {activeTab === 'mutual' ? (
          isLoadingConnections && mutualFollowersList.length === 0 ? (
            <View style={styles.emptyStateContainer}>
              <ActivityIndicator size="small" color={colors.textPrimary} />
              <Text style={[styles.emptySubtitle, { marginTop: 12 }]}>
                Loading mutual followers...
              </Text>
            </View>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.listContent,
                { paddingTop: 12, paddingBottom: insets.bottom + 24 },
              ]}
            >
              {/* SECTION 1: FOLLOWED BY (Top 5 + Expandable "X more") */}
              {mutualFollowersList.length > 0 && (
                <View style={styles.mutualSection}>
                  <Text style={styles.sectionHeaderText}>Followed by</Text>

                  {(mutualExpanded ? mutualFollowersList : mutualFollowersList.slice(0, 5)).map(
                    (item) => {
                      const isFollowingThisUser = followedSellerIds.includes(item.id);
                      const subtitle = item.location ? item.location.split(',')[0].trim() : '';
                      return (
                        <View key={`mutual-${item.id}`} style={styles.mutualUserRow}>
                          <TouchableOpacity
                            style={styles.mutualAvatarWrap}
                            activeOpacity={0.8}
                            onPress={() => handleUserClick(item)}
                          >
                            {item.avatar_url ? (
                              <Image
                                source={{ uri: item.avatar_url }}
                                style={styles.avatarImg}
                                contentFit="cover"
                              />
                            ) : (
                              <DefaultUserAvatar size={48} />
                            )}
                          </TouchableOpacity>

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
                            {Boolean(subtitle) && (
                              <Text style={styles.mutualSubText} numberOfLines={1}>
                                {subtitle}
                              </Text>
                            )}
                          </TouchableOpacity>

                          <View style={styles.actionBtnWrap}>
                            <TouchableOpacity
                              style={[
                                styles.followBtn,
                                isFollowingThisUser
                                  ? styles.followingBtnActive
                                  : styles.followBtnPrimary,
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
                          </View>
                        </View>
                      );
                    }
                  )}

                  {/* EXPANDABLE "X MORE" ROW */}
                  {!mutualExpanded && mutualFollowersList.length > 5 && (() => {
                    const remainingList = mutualFollowersList.slice(5);
                    const previewA = remainingList[0];
                    const previewB = remainingList[1];
                    const previewNames = remainingList
                      .slice(0, 3)
                      .map((m) => m.full_name)
                      .join(', ');
                    return (
                      <TouchableOpacity
                        style={styles.mutualMoreRow}
                        onPress={() => {
                          triggerHaptic();
                          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                          setMutualExpanded(true);
                        }}
                        activeOpacity={0.75}
                      >
                        <View style={styles.moreStackSlot}>
                          {previewB && (
                            <View style={styles.moreMiniAvatarBack}>
                              {previewB.avatar_url ? (
                                <Image
                                  source={{ uri: previewB.avatar_url }}
                                  style={styles.avatarImg}
                                  contentFit="cover"
                                />
                              ) : (
                                <DefaultUserAvatar size={28} />
                              )}
                            </View>
                          )}
                          {previewA && (
                            <View style={styles.moreMiniAvatarFront}>
                              {previewA.avatar_url ? (
                                <Image
                                  source={{ uri: previewA.avatar_url }}
                                  style={styles.avatarImg}
                                  contentFit="cover"
                                />
                              ) : (
                                <DefaultUserAvatar size={28} />
                              )}
                            </View>
                          )}
                        </View>

                        <View style={styles.userInfoCol}>
                          <Text style={styles.userNameText}>
                            {remainingList.length} more
                          </Text>
                          <Text style={styles.mutualSubText} numberOfLines={1}>
                            {previewNames}
                            {remainingList.length > 3 ? '...' : ''}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })()}
                </View>
              )}

              {/* SECTION 2: SUGGESTED FOR YOU */}
              {suggestedForYouList.length > 0 && (
                <View style={styles.suggestedSection}>
                  <Text style={styles.sectionHeaderText}>Suggested for you</Text>

                  {suggestedForYouList.map((item) => {
                    const isFollowingThisUser = followedSellerIds.includes(item.id);
                    const subtitle = item.location
                      ? item.location.split(',')[0].trim()
                      : 'Suggested for you';
                    return (
                      <View key={`suggested-${item.id}`} style={styles.mutualUserRow}>
                        <TouchableOpacity
                          style={styles.mutualAvatarWrap}
                          activeOpacity={0.8}
                          onPress={() => handleUserClick(item)}
                        >
                          {item.avatar_url ? (
                            <Image
                              source={{ uri: item.avatar_url }}
                              style={styles.avatarImg}
                              contentFit="cover"
                            />
                          ) : (
                            <DefaultUserAvatar size={48} />
                          )}
                        </TouchableOpacity>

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
                          <Text style={styles.mutualSubText} numberOfLines={1}>
                            {subtitle}
                          </Text>
                        </TouchableOpacity>

                        <View style={styles.suggestedRightGroup}>
                          <TouchableOpacity
                            style={[
                              styles.followBtn,
                              styles.followBtnCompact,
                              isFollowingThisUser
                                ? styles.followingBtnActive
                                : styles.followBtnPrimary,
                            ]}
                            onPress={() => {
                              if (!isFollowingThisUser) {
                                setSessionFollowedSuggestedIds((prev) =>
                                  prev.includes(item.id) ? prev : [...prev, item.id]
                                );
                              }
                              handleFollowToggle(item);
                            }}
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

                          <TouchableOpacity
                            style={styles.dismissSuggestBtn}
                            onPress={() => {
                              triggerHaptic();
                              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                              setDismissedSuggestedIds((prev) => [...prev, item.id]);
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                            accessibilityLabel="Dismiss suggestion"
                          >
                            <Ionicons name="close" size={18} color={colors.textMuted} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          )
        ) : (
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
        )}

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
      <View style={styles.inlineRoot}>
        <Animated.View
          pointerEvents="none"
          style={[styles.inlineBackdrop, { opacity: slideAnim }]}
        />
        <Animated.View
          {...edgeSwipeResponder.panHandlers}
          style={[
            styles.inlinePageContainer,
            {
              transform: [
                {
                  translateX: slideAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [SCREEN_WIDTH, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <StatusBar style={colors.statusBar} />
          {pageBody}
          {visible && <VoiceCallModalPortal zIndex={500} />}
        </Animated.View>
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
      <View style={{ flex: 1 }}>
        <StatusBar style={colors.statusBar} />
        {pageBody}
        {visible && <VoiceCallModalPortal zIndex={500} />}
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  inlineRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 270,
    elevation: 270,
  },
  inlineBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.32)',
  },
  inlinePageContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.bg,
  },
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
  tabButtonTextCompact: {
    fontSize: 13.5,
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
  activeUnderlineCompact: {
    left: 14,
    right: 14,
  },

  /* Mutual Sections */
  mutualSection: {
    marginBottom: 18,
  },
  suggestedSection: {
    marginTop: 4,
    marginBottom: 12,
  },
  sectionHeaderText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  mutualUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
  },
  mutualAvatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    marginRight: 12,
  },
  mutualSubText: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  mutualMoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  moreStackSlot: {
    width: 48,
    height: 48,
    marginRight: 12,
    position: 'relative',
  },
  moreMiniAvatarBack: {
    position: 'absolute',
    top: 2,
    left: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  moreMiniAvatarFront: {
    position: 'absolute',
    bottom: 2,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  suggestedRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  followBtnCompact: {
    minWidth: 82,
    paddingHorizontal: 14,
  },
  dismissSuggestBtn: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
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
