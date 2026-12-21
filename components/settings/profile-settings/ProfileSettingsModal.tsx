import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Switch,
  ActivityIndicator,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import { Ionicons, FontAwesome5 } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../../types/marketplace';
import { ThemeMode, useTheme } from '../../../lib/core/themeContext';
import { usePresence } from '../../../lib/presence/presenceContext';
import { deleteCurrentSellerAccount } from '../../../lib/auth/sellerAuth';
import { CenteredConfirmDialog } from '../../common/CenteredConfirmDialog';
import { CenteredSuccessHud } from '../../common/CenteredSuccessHud';
import { ThemeView } from './subviews/ThemeView';
import { ActivityStatusView } from './subviews/ActivityStatusView';
import { PermissionsView } from './subviews/PermissionsView';
import { InviteFriendsView } from './subviews/InviteFriendsView';
import { AboutView } from './subviews/AboutView';
import { ManageAccountView } from './subviews/ManageAccountView';
import { HelpView } from './subviews/HelpView';
import { TermsView } from './subviews/TermsView';
import { PolicyView } from './subviews/PolicyView';
import { AlgorithmView } from './subviews/AlgorithmView';
import { BlockedAccountsView } from './subviews/BlockedAccountsView';
import {
  BlockedSellerEntry,
  getCachedBlockedRelation,
  subscribeToBlockChanges,
  unblockSeller,
} from '../../../lib/auth/blockService';

export type SettingsSubView =
  | 'main'
  | 'algorithm'
  | 'theme'
  | 'activity_status'
  | 'permissions'
  | 'blocked'
  | 'manage_account'
  | 'invite'
  | 'about'
  | 'help'
  | 'terms'
  | 'privacy';

interface ProfileSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  currentSeller: SellerProfile | null;
  selectedTheme: ThemeMode;
  onSelectTheme: (theme: ThemeMode) => void;
  selectedLanguage?: 'en' | 'sw';
  onSelectLanguage?: (lang: 'en' | 'sw') => void;
  onSignOut: () => void;
  onAccountDeleted?: (deletedUserId: string, deletedAccountName?: string) => void;
  onSellerUpdated?: (updated: any) => void;
  onAlgorithmUpdated?: (prefs: any) => void;
  isContactsSynced?: boolean;
  isSyncingContacts?: boolean;
  onToggleContactSync?: (enable: boolean) => void;
  hasOverlayAbove?: boolean;
  onOpenAccountSwitcher?: () => void;
  savedAccountsCount?: number;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  visible,
  onClose,
  currentSeller,
  selectedTheme,
  onSelectTheme,
  selectedLanguage,
  onSelectLanguage,
  onSignOut,
  onAccountDeleted,
  onSellerUpdated,
  onAlgorithmUpdated,
  isContactsSynced = false,
  isSyncingContacts = false,
  onToggleContactSync,
  hasOverlayAbove = false,
  onOpenAccountSwitcher,
  savedAccountsCount = 1,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { showOnlineStatus, setShowOnlineStatus } = usePresence();
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const scrollRef = useRef<any>(null);
  const [activeSubView, setActiveSubView] = useState<SettingsSubView>('main');
  const [algorithmFlowStep, setAlgorithmFlowStep] = useState<number>(0);
  const [hasSavedAlgorithm, setHasSavedAlgorithm] = useState<boolean>(() =>
    Boolean(
      (currentSeller as any)?.algorithm_location ||
        (Array.isArray((currentSeller as any)?.algorithm_subcategories) &&
          (currentSeller as any).algorithm_subcategories.length > 0)
    )
  );
  const [showAlgorithmDiscardDialog, setShowAlgorithmDiscardDialog] = useState(false);
  const [showAlgorithmResetDialog, setShowAlgorithmResetDialog] = useState(false);
  const [algorithmResetSignal, setAlgorithmResetSignal] = useState(0);
  const [showLogoutConfirmDialog, setShowLogoutConfirmDialog] = useState(false);
  const [showDeleteAccountDialog, setShowDeleteAccountDialog] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [blockedCount, setBlockedCount] = useState<number>(
    () => getCachedBlockedRelation(currentSeller?.id).blockedByMe.length
  );
  const [pendingUnblock, setPendingUnblock] = useState<BlockedSellerEntry | null>(null);
  const [isUnblocking, setIsUnblocking] = useState(false);
  const [unblockSuccessName, setUnblockSuccessName] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(visible);
  const slideAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [renderedSubView, setRenderedSubView] = useState<
    Exclude<SettingsSubView, 'main'> | null
  >(null);
  const subViewSlideAnim = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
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
          setActiveSubView('main');
          setRenderedSubView(null);
          subViewSlideAnim.setValue(0);
          setAlgorithmFlowStep(0);
          setShowAlgorithmDiscardDialog(false);
          setShowAlgorithmResetDialog(false);
          setShowLogoutConfirmDialog(false);
          setShowDeleteAccountDialog(false);
          setIsDeletingAccount(false);
          setPendingUnblock(null);
        }
      });
    }
  }, [visible, slideAnim, subViewSlideAnim, isMounted]);

  useEffect(() => {
    if (activeSubView !== 'main') {
      const isOpeningFromMain = renderedSubView === null;
      setRenderedSubView(activeSubView);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      if (isOpeningFromMain) {
        subViewSlideAnim.stopAnimation();
        subViewSlideAnim.setValue(0);
        Animated.timing(subViewSlideAnim, {
          toValue: 1,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    } else if (renderedSubView) {
      Keyboard.dismiss();
      subViewSlideAnim.stopAnimation();
      Animated.timing(subViewSlideAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setRenderedSubView(null);
          setAlgorithmFlowStep(0);
          setShowAlgorithmDiscardDialog(false);
        }
      });
    }
  }, [activeSubView, subViewSlideAnim, renderedSubView]);

  useEffect(() => {
    setBlockedCount(getCachedBlockedRelation(currentSeller?.id).blockedByMe.length);
    const unsubscribe = subscribeToBlockChanges((state) => {
      setBlockedCount(state.blockedByMe.length);
    });
    return unsubscribe;
  }, [currentSeller?.id, visible]);

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const handleBack = () => {
    triggerHaptic();
    if (showAlgorithmDiscardDialog) {
      setShowAlgorithmDiscardDialog(false);
      return;
    }
    if (showAlgorithmResetDialog) {
      setShowAlgorithmResetDialog(false);
      return;
    }
    if (showLogoutConfirmDialog) {
      setShowLogoutConfirmDialog(false);
      return;
    }
    if (showDeleteAccountDialog) {
      if (!isDeletingAccount) {
        setShowDeleteAccountDialog(false);
      }
      return;
    }
    if (pendingUnblock && !isUnblocking) {
      setPendingUnblock(null);
      return;
    }
    if (activeSubView === 'algorithm' && algorithmFlowStep > 0) {
      if (hasSavedAlgorithm) {
        setAlgorithmFlowStep(0);
      } else if (algorithmFlowStep === 2) {
        setAlgorithmFlowStep(1);
      } else {
        setShowAlgorithmDiscardDialog(true);
      }
      return;
    }
    if (activeSubView === 'help' || activeSubView === 'terms' || activeSubView === 'privacy') {
      setActiveSubView('about');
      return;
    }
    if (activeSubView !== 'main') {
      setActiveSubView('main');
    } else {
      Keyboard.dismiss();
      onClose();
    }
  };

  const activeSubViewRef = useRef(activeSubView);
  activeSubViewRef.current = activeSubView;
  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;
  const hasOverlayAboveRef = useRef(hasOverlayAbove);
  hasOverlayAboveRef.current = hasOverlayAbove;
  const canSwipeBackMainRef = useRef(false);
  canSwipeBackMainRef.current =
    activeSubView === 'main' &&
    !renderedSubView &&
    !showAlgorithmDiscardDialog &&
    !showAlgorithmResetDialog &&
    !showLogoutConfirmDialog &&
    !showDeleteAccountDialog &&
    !pendingUnblock &&
    !unblockSuccessName;
  const canSwipeBackSubViewRef = useRef(false);
  canSwipeBackSubViewRef.current =
    Boolean(renderedSubView) &&
    algorithmFlowStep === 0 &&
    !showAlgorithmDiscardDialog &&
    !showAlgorithmResetDialog &&
    !showLogoutConfirmDialog &&
    !showDeleteAccountDialog &&
    !pendingUnblock &&
    !unblockSuccessName;

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hasOverlayAboveRef.current) return false;
      handleBackRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        canSwipeBackMainRef.current &&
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
          triggerHaptic();
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              setActiveSubView('main');
              setRenderedSubView(null);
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

  const subViewEdgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        canSwipeBackSubViewRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        subViewSlideAnim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          Keyboard.dismiss();
          triggerHaptic();
          const currentView = activeSubViewRef.current;
          if (
            currentView === 'help' ||
            currentView === 'terms' ||
            currentView === 'privacy'
          ) {
            setActiveSubView('about');
            Animated.timing(subViewSlideAnim, {
              toValue: 1,
              duration: 140,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start();
            return;
          }
          Animated.timing(subViewSlideAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setRenderedSubView(null);
              setActiveSubView('main');
            }
          });
        } else {
          Animated.timing(subViewSlideAnim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(subViewSlideAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const getHeaderTitle = (view: SettingsSubView = activeSubView) => {
    switch (view) {
      case 'algorithm':
        return 'Algorithm';
      case 'theme':
        return 'Theme';
      case 'activity_status':
        return 'Online status';
      case 'permissions':
        return 'Permissions';
      case 'blocked':
        return 'Blocked Accounts';
      case 'manage_account':
        return 'Manage Account';
      case 'invite':
        return 'Invite Friends';
      case 'about':
        return 'About';
      case 'help':
        return 'Help & Support';
      case 'terms':
        return 'Terms';
      case 'privacy':
        return 'Privacy Policy';
      default:
        return 'Settings';
    }
  };

  if (!isMounted) return null;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, { opacity: slideAnim }]}
      />
      <Animated.View
        {...edgeSwipeResponder.panHandlers}
        style={[
          styles.pageContainer,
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
        <View style={[styles.container, { backgroundColor: colors.bg }]}>
        {/* Main Settings Header */}
        <View
          style={[
            styles.header,
            {
              paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16),
              backgroundColor: colors.bg,
              borderBottomColor: colors.borderSubtle,
            },
          ]}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              triggerHaptic();
              Keyboard.dismiss();
              onClose();
            }}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Settings
          </Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
              {/* 1. PREFERENCES */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Preferences</Text>

              {/* Algorithm Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('algorithm');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <FontAwesome5 name="brain" size={19} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Algorithm</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Theme Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 20, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('theme');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons
                      name={
                        selectedTheme === 'system'
                          ? 'phone-portrait-outline'
                          : selectedTheme === 'dark'
                          ? 'moon'
                          : 'sunny'
                      }
                      size={21}
                      color={colors.textPrimary}
                    />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Theme</Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textMuted, marginRight: 6 }}>
                    {selectedTheme === 'system'
                      ? 'System'
                      : selectedTheme === 'dark'
                      ? 'Dark'
                      : 'Light'}
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* 2. PRIVACY */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Privacy</Text>

              {/* Activity Navigation Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('activity_status');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="radio-button-on" size={20} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Online status</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Permissions Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('permissions');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="key" size={20} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Permissions</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Blocked Accounts Card */}
              <TouchableOpacity
                style={[
                  styles.card,
                  {
                    marginBottom: onToggleContactSync ? 12 : 20,
                    backgroundColor: colors.cardBg,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('blocked');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="ban" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Blocked Accounts</Text>
                  {blockedCount > 0 && (
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMuted, marginRight: 6 }}>
                      {blockedCount}
                    </Text>
                  )}
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Sync Contacts Toggle Card */}
              {onToggleContactSync && (
                <View
                  style={[styles.card, { marginBottom: 20, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                >
                  <View style={styles.cardRow}>
                    <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                      <Ionicons name="people" size={21} color={colors.textPrimary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary, flex: 1 }]}>Sync Contacts</Text>
                    {isSyncingContacts ? (
                      <ActivityIndicator size="small" color={colors.textPrimary} />
                    ) : (
                      <Switch
                        value={isContactsSynced}
                        onValueChange={(val) => {
                          triggerHaptic();
                          onToggleContactSync(val);
                        }}
                        trackColor={{ false: '#CBD5E1', true: isDark ? '#FFFFFF' : '#000000' }}
                        thumbColor={isDark ? '#000000' : '#FFFFFF'}
                      />
                    )}
                  </View>
                </View>
              )}

              {/* 3. ACCOUNT */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Account</Text>

              {/* Manage Account Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('manage_account');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="person-circle" size={22} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Manage Account</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Invite Friends Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('invite');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="paper-plane" size={20} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Invite Friends</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* About Card (Help & Support, Terms, Privacy Policy) */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 20, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('about');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="information-circle" size={22} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>About</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* 4. LOGIN */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Login</Text>

              {/* Add Account Card */}
              {Boolean(onOpenAccountSwitcher) && (
                <TouchableOpacity
                  style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                  onPress={() => {
                    triggerHaptic();
                    onOpenAccountSwitcher?.();
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.cardRow}>
                    <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                      <Ionicons name="person-add" size={21} color={colors.textPrimary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Add Account</Text>
                    {savedAccountsCount > 1 && (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMuted, marginRight: 6 }}>
                        {savedAccountsCount}
                      </Text>
                    )}
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </View>
                </TouchableOpacity>
              )}

              {/* Log Out Card */}
              <TouchableOpacity
                style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.dangerBorder, marginBottom: 18 }]}
                onPress={() => {
                  triggerHaptic();
                  setShowLogoutConfirmDialog(true);
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.dangerBg }]}>
                    <Ionicons name="log-out" size={21} color={colors.danger} />
                  </View>
                  <Text style={[styles.cardTitle, { flex: 1, color: colors.danger }]}>Log Out</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.danger} />
                </View>
              </TouchableOpacity>

              <Text style={[styles.versionFooter, { color: colors.textMuted }]}>
                NIA v{appVersion}
              </Text>
        </ScrollView>

        {/* RIGHT-TO-LEFT SLIDING SUBPAGE OVERLAY */}
        {renderedSubView !== null && (
          <Animated.View
            {...subViewEdgeSwipeResponder.panHandlers}
            style={[
              styles.subViewContainer,
              {
                backgroundColor: colors.bg,
                transform: [
                  {
                    translateX: subViewSlideAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [SCREEN_WIDTH, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View
              style={[
                styles.header,
                {
                  paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16),
                  backgroundColor: colors.bg,
                  borderBottomColor: colors.borderSubtle,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.backBtn}
                onPress={handleBack}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
                {renderedSubView === 'algorithm'
                  ? algorithmFlowStep === 1
                    ? 'Location'
                    : algorithmFlowStep === 2
                    ? 'Interests'
                    : hasSavedAlgorithm
                    ? 'Your Algorithm'
                    : 'Algorithm'
                  : getHeaderTitle(renderedSubView)}
              </Text>
              {renderedSubView === 'algorithm' &&
                algorithmFlowStep > 0 &&
                !hasSavedAlgorithm ? (
                <View style={[styles.stepBadge, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.stepBadgeText, { color: colors.textPrimary }]}>
                    Step {algorithmFlowStep} of 2
                  </Text>
                </View>
              ) : renderedSubView === 'algorithm' &&
                algorithmFlowStep === 0 &&
                hasSavedAlgorithm ? (
                <TouchableOpacity
                  onPress={() => {
                    triggerHaptic();
                    setShowAlgorithmResetDialog(true);
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  activeOpacity={0.7}
                  style={{ minWidth: 40, alignItems: 'flex-end' }}
                >
                  <Text style={[styles.headerResetText, { color: colors.danger }]}>
                    Reset
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={{ width: 40 }} />
              )}
            </View>

            <ScrollView
              ref={scrollRef}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {renderedSubView === 'algorithm' ? (
                <AlgorithmView
                  currentSeller={currentSeller}
                  onPreferencesSaved={onAlgorithmUpdated}
                  onSellerUpdated={onSellerUpdated}
                  currentStep={algorithmFlowStep}
                  onStepChange={setAlgorithmFlowStep}
                  onSavedStateChange={setHasSavedAlgorithm}
                  resetSignal={algorithmResetSignal}
                />
              ) : renderedSubView === 'manage_account' ? (
                <ManageAccountView
                  currentSeller={currentSeller}
                  onPressDeleteAccount={() => setShowDeleteAccountDialog(true)}
                />
              ) : renderedSubView === 'permissions' ? (
                <PermissionsView />
              ) : renderedSubView === 'invite' ? (
                <InviteFriendsView />
              ) : renderedSubView === 'about' ? (
                <AboutView
                  appVersion={appVersion}
                  onSelectSection={(sec) => setActiveSubView(sec)}
                />
              ) : renderedSubView === 'help' ? (
                <HelpView />
              ) : renderedSubView === 'terms' ? (
                <TermsView />
              ) : renderedSubView === 'privacy' ? (
                <PolicyView />
              ) : renderedSubView === 'theme' ? (
                <ThemeView
                  selectedTheme={selectedTheme}
                  onSelectTheme={onSelectTheme}
                />
              ) : renderedSubView === 'activity_status' ? (
                <ActivityStatusView
                  showOnlineStatus={showOnlineStatus}
                  onSelect={(show) => void setShowOnlineStatus(show)}
                />
              ) : renderedSubView === 'blocked' ? (
                <BlockedAccountsView
                  currentSeller={currentSeller}
                  unblockingId={isUnblocking && pendingUnblock ? pendingUnblock.id : null}
                  onRequestUnblock={(entry) => {
                    triggerHaptic();
                    setPendingUnblock(entry);
                  }}
                />
              ) : null}
            </ScrollView>
          </Animated.View>
        )}

        <CenteredConfirmDialog
          inline={true}
          visible={showAlgorithmDiscardDialog}
          title="Discard changes?"
          message="If you leave now, your unsaved algorithm selections will be lost."
          iconName="trash-outline"
          iconColor="#EF4444"
          cancelText="Cancel"
          confirmText="Discard"
          isDestructive={true}
          onCancel={() => setShowAlgorithmDiscardDialog(false)}
          onConfirm={() => {
            setShowAlgorithmDiscardDialog(false);
            setAlgorithmFlowStep(0);
          }}
        />

        <CenteredConfirmDialog
          inline={true}
          visible={showAlgorithmResetDialog}
          title="Reset algorithm?"
          message="Your feed will return to default discovery until you set it up again."
          iconName="refresh-outline"
          iconColor={colors.danger}
          cancelText="Cancel"
          confirmText="Reset"
          isDestructive={true}
          onCancel={() => setShowAlgorithmResetDialog(false)}
          onConfirm={() => {
            setShowAlgorithmResetDialog(false);
            setAlgorithmResetSignal((prev) => prev + 1);
          }}
        />

        <CenteredConfirmDialog
          inline={true}
          visible={showLogoutConfirmDialog}
          title="Log out of Nia?"
          message={
            savedAccountsCount > 1
              ? `Log out of ${currentSeller?.full_name || 'this account'}? You'll be switched to your other signed-in account.`
              : "Are you sure you want to log out? You'll need to sign in again to access your store and listings."
          }
          iconName="log-out-outline"
          iconColor={colors.danger}
          cancelText="Cancel"
          confirmText="Log Out"
          isDestructive={true}
          onCancel={() => setShowLogoutConfirmDialog(false)}
          onConfirm={() => {
            setShowLogoutConfirmDialog(false);
            onClose();
            onSignOut();
          }}
        />

        <CenteredConfirmDialog
          inline={true}
          visible={showDeleteAccountDialog}
          title="Delete your Nia account?"
          message={
            savedAccountsCount > 1
              ? "This permanently deletes your profile, listings, stories, and account data. You'll be switched to another signed-in account. This cannot be undone."
              : 'This permanently deletes your profile, listings, stories, and account data. This action cannot be undone.'
          }
          iconName="trash-outline"
          iconColor={colors.danger}
          cancelText="Cancel"
          confirmText={isDeletingAccount ? 'Deleting...' : 'Delete Account'}
          isDestructive={true}
          onCancel={() => {
            if (!isDeletingAccount) setShowDeleteAccountDialog(false);
          }}
          onConfirm={async () => {
            if (isDeletingAccount) return;
            const deletingId = String(currentSeller?.id || '');
            const deletingName = currentSeller?.full_name || 'Your account';
            setIsDeletingAccount(true);
            const res = await deleteCurrentSellerAccount();
            setIsDeletingAccount(false);
            if (!res.success) {
              Alert.alert(
                'Could not delete account',
                res.error || 'Please try again in a moment.'
              );
              return;
            }
            setShowDeleteAccountDialog(false);
            onClose();
            if (onAccountDeleted) {
              onAccountDeleted(deletingId, deletingName);
            } else {
              onSignOut();
            }
          }}
        />

        {/* Unblock Account Confirmation */}
        <CenteredConfirmDialog
          inline={true}
          visible={Boolean(pendingUnblock)}
          title={`Unblock ${pendingUnblock?.full_name || 'this account'}?`}
          message="They will be able to see your profile and listings again on Nia."
          iconName="person-add-outline"
          iconColor={colors.textPrimary}
          cancelText="Cancel"
          confirmText={isUnblocking ? 'Unblocking...' : 'Unblock'}
          isDestructive={false}
          onCancel={() => {
            if (!isUnblocking) setPendingUnblock(null);
          }}
          onConfirm={async () => {
            if (!pendingUnblock || !currentSeller?.id || isUnblocking) return;
            const target = pendingUnblock;
            setIsUnblocking(true);
            const res = await unblockSeller(currentSeller.id, target.id);
            setIsUnblocking(false);
            setPendingUnblock(null);
            if (res.ok) {
              setUnblockSuccessName(target.full_name);
            }
          }}
        />

        <CenteredSuccessHud
          inline={true}
          visible={Boolean(unblockSuccessName)}
          title="Account Unblocked"
          subtitle={
            unblockSuccessName
              ? `${unblockSuccessName} has been unblocked.`
              : 'Account has been unblocked.'
          }
          iconName="checkmark-circle"
          iconColor="#059669"
          iconBgColor="rgba(5, 150, 105, 0.14)"
          buttonText="Done"
          onDismiss={() => setUnblockSuccessName(null)}
        />
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 280,
    elevation: 280,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.32)',
  },
  pageContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  subViewContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 120,
    elevation: 120,
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    zIndex: 100,
    elevation: 4,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
  },
  stepBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  stepBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#000000',
  },
  headerResetText: {
    fontSize: 14,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 48,
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 20,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 24,
  },
});
