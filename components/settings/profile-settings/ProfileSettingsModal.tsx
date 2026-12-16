import React, { useState, useEffect, useRef } from 'react';
import {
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
import { Ionicons, FontAwesome5 } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../../types/marketplace';
import { ThemeMode, useTheme } from '../../../lib/core/themeContext';
import { CenteredConfirmDialog } from '../../common/CenteredConfirmDialog';
import { CenteredSuccessHud } from '../../common/CenteredSuccessHud';
import { CoinRechargeModal } from '../../wallet/CoinRechargeModal';
import { ThemeView } from './subviews/ThemeView';
import { LanguageView } from './subviews/LanguageView';
import { TipsView } from './subviews/TipsView';
import { HelpView } from './subviews/HelpView';
import { TermsView } from './subviews/TermsView';
import { PolicyView } from './subviews/PolicyView';
import { VerificationView } from './subviews/VerificationView';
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
  | 'verification'
  | 'tips'
  | 'help'
  | 'terms'
  | 'privacy'
  | 'theme'
  | 'language'
  | 'blocked';

interface ProfileSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  currentSeller: SellerProfile | null;
  selectedTheme: ThemeMode;
  onSelectTheme: (theme: ThemeMode) => void;
  selectedLanguage: 'en' | 'sw';
  onSelectLanguage: (lang: 'en' | 'sw') => void;
  onSignOut: () => void;
  onSellerUpdated?: (updated: any) => void;
  onAlgorithmUpdated?: (prefs: any) => void;
  isContactsSynced?: boolean;
  isSyncingContacts?: boolean;
  onToggleContactSync?: (enable: boolean) => void;
  coinsBalance?: number;
  onDeductCoins?: (amount: number) => void;
  onCoinsRecharged?: (addedCoins: number) => void;
  onOpenRecharge?: () => void;
  onOpenWallet?: () => void;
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
  onSellerUpdated,
  onAlgorithmUpdated,
  isContactsSynced = false,
  isSyncingContacts = false,
  onToggleContactSync,
  coinsBalance = 0,
  onDeductCoins,
  onCoinsRecharged,
  onOpenRecharge,
  onOpenWallet,
  hasOverlayAbove = false,
  onOpenAccountSwitcher,
  savedAccountsCount = 1,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const scrollRef = useRef<any>(null);
  const [activeSubView, setActiveSubView] = useState<SettingsSubView>('main');
  const [verificationFlowStep, setVerificationFlowStep] = useState<number | null>(null);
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
  const [showVerificationDiscardDialog, setShowVerificationDiscardDialog] = useState(false);
  const [showLogoutConfirmDialog, setShowLogoutConfirmDialog] = useState(false);
  const [showInlineRecharge, setShowInlineRecharge] = useState(false);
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
          setVerificationFlowStep(null);
          setAlgorithmFlowStep(0);
          setShowInlineRecharge(false);
          setShowAlgorithmDiscardDialog(false);
          setShowAlgorithmResetDialog(false);
          setShowVerificationDiscardDialog(false);
          setShowLogoutConfirmDialog(false);
          setPendingUnblock(null);
        }
      });
    }
  }, [visible, slideAnim, subViewSlideAnim, isMounted]);

  useEffect(() => {
    if (activeSubView !== 'main') {
      setRenderedSubView(activeSubView);
      subViewSlideAnim.stopAnimation();
      subViewSlideAnim.setValue(0);
      Animated.timing(subViewSlideAnim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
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
          setVerificationFlowStep(null);
          setAlgorithmFlowStep(0);
          setShowVerificationDiscardDialog(false);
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

  const handleRequestScrollUp = (offset = 260) => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: offset, animated: true });
    }, 100);
  };

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const handleBack = () => {
    triggerHaptic();
    if (showInlineRecharge) {
      setShowInlineRecharge(false);
      return;
    }
    if (showAlgorithmDiscardDialog) {
      setShowAlgorithmDiscardDialog(false);
      return;
    }
    if (showAlgorithmResetDialog) {
      setShowAlgorithmResetDialog(false);
      return;
    }
    if (showVerificationDiscardDialog) {
      setShowVerificationDiscardDialog(false);
      return;
    }
    if (showLogoutConfirmDialog) {
      setShowLogoutConfirmDialog(false);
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
    if (activeSubView === 'verification' && verificationFlowStep !== null) {
      if (verificationFlowStep === 2) {
        setVerificationFlowStep(1);
      } else if (verificationFlowStep === 1) {
        setShowVerificationDiscardDialog(true);
      } else {
        setVerificationFlowStep(null);
      }
      return;
    }
    if (activeSubView !== 'main') {
      setActiveSubView('main');
    } else {
      Keyboard.dismiss();
      onClose();
    }
  };

  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;
  const hasOverlayAboveRef = useRef(hasOverlayAbove);
  hasOverlayAboveRef.current = hasOverlayAbove;
  const canSwipeBackMainRef = useRef(false);
  canSwipeBackMainRef.current =
    activeSubView === 'main' &&
    !renderedSubView &&
    !showInlineRecharge &&
    !showAlgorithmDiscardDialog &&
    !showAlgorithmResetDialog &&
    !showVerificationDiscardDialog &&
    !showLogoutConfirmDialog &&
    !pendingUnblock &&
    !unblockSuccessName;
  const canSwipeBackSubViewRef = useRef(false);
  canSwipeBackSubViewRef.current =
    Boolean(renderedSubView) &&
    algorithmFlowStep === 0 &&
    verificationFlowStep === null &&
    !showInlineRecharge &&
    !showAlgorithmDiscardDialog &&
    !showAlgorithmResetDialog &&
    !showVerificationDiscardDialog &&
    !showLogoutConfirmDialog &&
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
      case 'verification':
        return 'Verification';
      case 'tips':
        return 'Safety Tips';
      case 'help':
        return 'Help';
      case 'terms':
        return 'Terms';
      case 'privacy':
        return 'Policy';
      case 'theme':
        return 'Theme';
      case 'language':
        return 'Language';
      case 'blocked':
        return 'Blocked Accounts';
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
              {/* 1. TOOLS */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Tools</Text>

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

              {/* Verification Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('verification');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Image
                      source={require('../../../assets/black-badge.png')}
                      style={{ width: 22, height: 22 }}
                      contentFit="contain"
                      tintColor={colors.logoTint}
                    />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Verification</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Wallet Card */}
              {onOpenWallet && (
                <TouchableOpacity
                  style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                  onPress={() => {
                    triggerHaptic();
                    onOpenWallet();
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.cardRow}>
                    <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                      <Ionicons name="wallet" size={21} color={colors.textPrimary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary, flex: 1 }]}>Wallet</Text>
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: '700',
                        color: colors.textMuted,
                        marginRight: 6,
                      }}
                    >
                      {coinsBalance.toLocaleString()} coins
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </View>
                </TouchableOpacity>
              )}

              {/* Contact Sync Toggle Card */}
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

              {/* 2. PREFERENCES */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Preferences</Text>

              {/* Theme Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('theme');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons
                      name={selectedTheme === 'dark' ? 'moon' : 'sunny'}
                      size={21}
                      color={colors.textPrimary}
                    />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Theme</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Language Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('language');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="globe" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Language</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>



              {/* 3. HELP */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Help</Text>

              {/* Tips Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('tips');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="bulb" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Tips</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Help Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('help');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="help-circle" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Help</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Terms Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('terms');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="document-text" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Terms</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* Policy Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 20, backgroundColor: colors.cardBg, borderColor: colors.border }]}
                onPress={() => {
                  triggerHaptic();
                  setActiveSubView('privacy');
                }}
                activeOpacity={0.7}
              >
                <View style={styles.cardRow}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.iconBg }]}>
                    <Ionicons name="shield-checkmark" size={21} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Policy</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {/* 4. ACCOUNT */}
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Account</Text>

              {/* Blocked Accounts Card */}
              <TouchableOpacity
                style={[styles.card, { marginBottom: 12, backgroundColor: colors.cardBg, borderColor: colors.border }]}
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
                style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.dangerBorder, marginBottom: 36 }]}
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
        </ScrollView>

        {/* RIGHT-TO-LEFT SLIDING SUBPAGE OVERLAY (Algorithm, Verification, Theme, Language, Tips, Help, Terms, Policy, Blocked) */}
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
                {renderedSubView === 'verification' && verificationFlowStep !== null
                  ? verificationFlowStep === 1
                    ? 'Personal Details'
                    : 'Durations'
                  : renderedSubView === 'algorithm'
                  ? algorithmFlowStep === 1
                    ? 'Location'
                    : algorithmFlowStep === 2
                    ? 'Interests'
                    : hasSavedAlgorithm
                    ? 'Your Algorithm'
                    : 'Algorithm'
                  : getHeaderTitle(renderedSubView)}
              </Text>
              {renderedSubView === 'verification' &&
              verificationFlowStep !== null &&
              verificationFlowStep <= 2 ? (
                <View style={[styles.stepBadge, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.stepBadgeText, { color: colors.textPrimary }]}>
                    Step {verificationFlowStep} of 2
                  </Text>
                </View>
              ) : renderedSubView === 'algorithm' &&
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
              ) : renderedSubView === 'verification' ? (
                <VerificationView
                  currentSeller={currentSeller}
                  onSellerUpdated={onSellerUpdated}
                  flowStep={verificationFlowStep}
                  onFlowStepChange={setVerificationFlowStep}
                  onRequestScrollUp={handleRequestScrollUp}
                  coinsBalance={coinsBalance}
                  onDeductCoins={onDeductCoins}
                  onOpenRecharge={() => setShowInlineRecharge(true)}
                />
              ) : renderedSubView === 'tips' ? (
                <TipsView />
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
              ) : renderedSubView === 'language' ? (
                <LanguageView
                  selectedLanguage={selectedLanguage}
                  onSelectLanguage={onSelectLanguage}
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
          visible={showVerificationDiscardDialog}
          title="Discard application?"
          message="If you leave now, your entered verification details will be lost."
          iconName="trash-outline"
          iconColor="#EF4444"
          cancelText="Cancel"
          confirmText="Discard"
          isDestructive={true}
          onCancel={() => setShowVerificationDiscardDialog(false)}
          onConfirm={() => {
            setShowVerificationDiscardDialog(false);
            setVerificationFlowStep(null);
          }}
        />

        <CenteredConfirmDialog
          inline={true}
          visible={showLogoutConfirmDialog}
          title="Log out of Nia?"
          message={
            savedAccountsCount > 1
              ? `Log out of ${currentSeller?.full_name || 'this account'}? You'll be switched to your other signed-in account.`
              : "Are you sure you want to log out? You'll need to sign in again to access your store, listings, and wallet."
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

        {/* IN-FLOW STACKED COIN RECHARGE (Opens smoothly ON TOP of Verification — zero close/reopen) */}
        <CoinRechargeModal
          inline={true}
          visible={showInlineRecharge}
          onClose={() => setShowInlineRecharge(false)}
          sellerId={currentSeller?.id}
          sellerPhone={currentSeller?.phone}
          coinsBalance={coinsBalance}
          onRechargeSuccess={(addedCoins) => {
            onCoinsRecharged?.(addedCoins);
          }}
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
});
