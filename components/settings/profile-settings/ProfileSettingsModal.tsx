import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Switch,
  ActivityIndicator,
} from 'react-native';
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
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const scrollRef = useRef<any>(null);
  const [activeSubView, setActiveSubView] = useState<SettingsSubView>('main');
  const [verificationFlowStep, setVerificationFlowStep] = useState<number | null>(null);
  const [algorithmFlowStep, setAlgorithmFlowStep] = useState<number>(0);
  const [showAlgorithmDiscardDialog, setShowAlgorithmDiscardDialog] = useState(false);
  const [showVerificationDiscardDialog, setShowVerificationDiscardDialog] = useState(false);
  const [showLogoutConfirmDialog, setShowLogoutConfirmDialog] = useState(false);
  const [showInlineRecharge, setShowInlineRecharge] = useState(false);
  const [blockedCount, setBlockedCount] = useState<number>(
    () => getCachedBlockedRelation(currentSeller?.id).blockedByMe.length
  );
  const [pendingUnblock, setPendingUnblock] = useState<BlockedSellerEntry | null>(null);
  const [isUnblocking, setIsUnblocking] = useState(false);
  const [unblockSuccessName, setUnblockSuccessName] = useState<string | null>(null);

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
      if (algorithmFlowStep === 2) {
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
      onClose();
    }
  };

  useEffect(() => {
    if (activeSubView !== 'verification') {
      setVerificationFlowStep(null);
      setShowVerificationDiscardDialog(false);
    }
    if (activeSubView !== 'algorithm') {
      setAlgorithmFlowStep(0);
      setShowAlgorithmDiscardDialog(false);
    }
  }, [activeSubView]);

  const getHeaderTitle = () => {
    switch (activeSubView) {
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

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleBack}
    >
      <StatusBar style={colors.statusBar} />
      <View style={[styles.container, { backgroundColor: colors.bg }]}>
        {/* Single Fixed Top Header */}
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
            {activeSubView === 'verification' && verificationFlowStep !== null
              ? verificationFlowStep === 1
                ? 'Personal Details'
                : 'Durations'
              : activeSubView === 'algorithm' && algorithmFlowStep > 0
              ? algorithmFlowStep === 1
                ? 'Location'
                : 'Interests'
              : getHeaderTitle()}
          </Text>
          {activeSubView === 'verification' && verificationFlowStep !== null && verificationFlowStep <= 2 ? (
            <View style={[styles.stepBadge, { backgroundColor: colors.surface }]}>
              <Text style={[styles.stepBadgeText, { color: colors.textPrimary }]}>Step {verificationFlowStep} of 2</Text>
            </View>
          ) : activeSubView === 'algorithm' && algorithmFlowStep > 0 ? (
            <View style={[styles.stepBadge, { backgroundColor: colors.surface }]}>
              <Text style={[styles.stepBadgeText, { color: colors.textPrimary }]}>Step {algorithmFlowStep} of 2</Text>
            </View>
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
          {activeSubView === 'main' ? (
            <>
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
                    onClose();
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
                    <Ionicons name="ban-outline" size={20} color={colors.textPrimary} />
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
            </>
          ) : activeSubView === 'algorithm' ? (
            <AlgorithmView
              currentSeller={currentSeller}
              onPreferencesSaved={onAlgorithmUpdated}
              currentStep={algorithmFlowStep}
              onStepChange={setAlgorithmFlowStep}
            />
          ) : activeSubView === 'verification' ? (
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
          ) : activeSubView === 'tips' ? (
            <TipsView />
          ) : activeSubView === 'help' ? (
            <HelpView />
          ) : activeSubView === 'terms' ? (
            <TermsView />
          ) : activeSubView === 'privacy' ? (
            <PolicyView />
          ) : activeSubView === 'theme' ? (
            <ThemeView
              selectedTheme={selectedTheme}
              onSelectTheme={onSelectTheme}
            />
          ) : activeSubView === 'language' ? (
            <LanguageView
              selectedLanguage={selectedLanguage}
              onSelectLanguage={onSelectLanguage}
            />
          ) : activeSubView === 'blocked' ? (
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
          message="Are you sure you want to log out? You'll need to sign in again to access your store, listings, and wallet."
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
          coinsBalance={coinsBalance}
          onRechargeSuccess={(addedCoins) => {
            onCoinsRecharged?.(addedCoins);
          }}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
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
