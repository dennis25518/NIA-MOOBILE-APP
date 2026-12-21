import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { supabase } from '../../lib/core/supabase';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import {
  AccountSwitchResult,
  MAX_SAVED_ACCOUNTS,
  pruneDeletedSavedAccounts,
  SavedAccountEntry,
} from '../../lib/auth/accountVault';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

interface AccountSwitcherSheetProps {
  visible: boolean;
  onClose: () => void;
  accounts: SavedAccountEntry[];
  activeAccountId: string;
  onSwitchAccount: (userId: string) => Promise<AccountSwitchResult>;
  onOpenAddAccountChoice: () => void;
  onReverifyAccount: (prefillPhone?: string | null) => void;
}

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    Haptics.impactAsync(style);
  } catch {}
};

export const AccountSwitcherSheet: React.FC<AccountSwitcherSheetProps> = ({
  visible,
  onClose,
  accounts,
  activeAccountId,
  onSwitchAccount,
  onOpenAddAccountChoice,
  onReverifyAccount,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [isMounted, setIsMounted] = useState(visible);
  const [switchingUserId, setSwitchingUserId] = useState<string | null>(null);
  const [unreadCountsByAccount, setUnreadCountsByAccount] = useState<Record<string, number>>({});
  const [expiredPrompt, setExpiredPrompt] = useState<{
    mode: 'relogin' | 'deleted';
    userId: string;
    fullName: string;
    phone: string | null;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const backdropAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const sheetAnim = useRef(new Animated.Value(visible ? 0 : 320)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const switchingRef = useRef(false);
  switchingRef.current = Boolean(switchingUserId);
  const expiredPromptRef = useRef(expiredPrompt);
  expiredPromptRef.current = expiredPrompt;

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (switchingRef.current) return true;
      if (expiredPromptRef.current) {
        setExpiredPrompt(null);
        return true;
      }
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  useEffect(() => {
    if (visible) {
      setIsMounted(true);
      setExpiredPrompt(null);
      setErrorBanner(null);
      backdropAnim.setValue(0);
      sheetAnim.setValue(320);
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetAnim, {
          toValue: 0,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (isMounted) {
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 160,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetAnim, {
          toValue: 320,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          setSwitchingUserId(null);
          setExpiredPrompt(null);
          setErrorBanner(null);
        }
      });
    }
  }, [visible, backdropAnim, sheetAnim, isMounted]);

  // Lightweight unread count fetch + stale deleted account pruning
  useEffect(() => {
    if (!visible) return;
    void pruneDeletedSavedAccounts();
    const inactiveIds = accounts
      .map((a) => a.userId)
      .filter((id) => id && id !== activeAccountId);

    if (inactiveIds.length === 0) {
      setUnreadCountsByAccount({});
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('recipient_id')
          .in('recipient_id', inactiveIds)
          .eq('is_read', false);

        if (cancelled || error || !Array.isArray(data)) return;
        const counts: Record<string, number> = {};
        for (const row of data) {
          const rid = String((row as any)?.recipient_id || '');
          if (rid) {
            counts[rid] = (counts[rid] || 0) + 1;
          }
        }
        setUnreadCountsByAccount(counts);
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, accounts, activeAccountId]);

  if (!isMounted) return null;

  const canAddMore = accounts.length < MAX_SAVED_ACCOUNTS;

  const handleSelectAccount = async (entry: SavedAccountEntry) => {
    if (switchingUserId) return;
    triggerHaptic();
    setErrorBanner(null);

    if (entry.userId === activeAccountId) {
      onClose();
      return;
    }

    setSwitchingUserId(entry.userId);
    const res = await onSwitchAccount(entry.userId);
    setSwitchingUserId(null);

    if (res.success) {
      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      onClose();
      return;
    }

    if (res.deleted) {
      setExpiredPrompt({
        mode: 'deleted',
        userId: entry.userId,
        fullName: entry.fullName,
        phone: null,
      });
      return;
    }

    if (res.expired) {
      setExpiredPrompt({
        mode: 'relogin',
        userId: entry.userId,
        fullName: entry.fullName,
        phone: res.phone ?? entry.phone ?? null,
      });
      return;
    }

    setErrorBanner(res.error || 'Could not switch accounts right now.');
  };

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <TouchableWithoutFeedback
        onPress={() => {
          if (!switchingUserId && !expiredPrompt) {
            onClose();
          }
        }}
      >
        <Animated.View
          style={[
            styles.backdrop,
            {
              opacity: backdropAnim,
            },
          ]}
        />
      </TouchableWithoutFeedback>

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom, 16) + 8,
              transform: [{ translateY: sheetAnim }],
            },
          ]}
        >
          <View style={styles.handlePill} />

          <View style={styles.headerRow}>
            <Text style={styles.headerTitle}>Accounts</Text>
          </View>

          {Boolean(errorBanner) && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={styles.errorBannerText} numberOfLines={2}>
                {errorBanner}
              </Text>
            </View>
          )}

          <ScrollView
            style={styles.accountsList}
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            {accounts.map((entry) => {
              const isActive = entry.userId === activeAccountId;
              const isSwitchingThis = switchingUserId === entry.userId;
              const unread = !isActive ? unreadCountsByAccount[entry.userId] || 0 : 0;

              return (
                <TouchableOpacity
                  key={entry.userId}
                  style={[styles.accountRow, isActive && styles.accountRowActive]}
                  activeOpacity={0.75}
                  disabled={Boolean(switchingUserId)}
                  onPress={() => void handleSelectAccount(entry)}
                >
                  <View style={styles.avatarWrap}>
                    {entry.avatarUrl ? (
                      <Image
                        source={{ uri: entry.avatarUrl }}
                        style={styles.avatarImg}
                        contentFit="cover"
                      />
                    ) : (
                      <DefaultUserAvatar size={46} />
                    )}
                  </View>

                  <View style={styles.accountInfo}>
                    <View style={styles.nameRow}>
                      <Text style={styles.accountName} numberOfLines={1}>
                        {sanitizeDisplayName(entry.fullName, 'Nia Seller')}
                      </Text>
                      {Boolean(entry.isVerified) && (
                        <Image
                          source={require('../../assets/black-badge.png')}
                          style={styles.verifiedBadge}
                          contentFit="contain"
                          tintColor={colors.logoTint}
                        />
                      )}
                    </View>
                    {Boolean(entry.phone) && (
                      <Text style={styles.accountPhone} numberOfLines={1}>
                        {entry.phone}
                      </Text>
                    )}
                  </View>

                  <View style={styles.rowRight}>
                    {isSwitchingThis ? (
                      <ActivityIndicator size="small" color={colors.textPrimary} />
                    ) : isActive ? (
                      <View style={styles.activeCheckCircle}>
                        <Ionicons name="checkmark" size={14} color={colors.primaryText} />
                      </View>
                    ) : unread > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>
                          {unread > 99 ? '99+' : String(unread)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {canAddMore ? (
            <TouchableOpacity
              style={styles.addAccountRow}
              activeOpacity={0.75}
              disabled={Boolean(switchingUserId)}
              onPress={() => {
                triggerHaptic();
                onOpenAddAccountChoice();
              }}
            >
              <View style={styles.addIconCircle}>
                <Ionicons name="add" size={24} color={colors.textPrimary} />
              </View>
              <Text style={styles.addAccountText}>Add account</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.limitNoteWrap}>
              <Text style={styles.limitNoteText}>
                Up to 5 accounts can be signed in on this device.
              </Text>
            </View>
          )}
        </Animated.View>

        {/* Inline plain-language re-sign-in / account-removed prompt */}
        {Boolean(expiredPrompt) && (
          <View style={styles.inlineDialogOverlay}>
            <TouchableWithoutFeedback onPress={() => setExpiredPrompt(null)}>
              <View style={styles.inlineDialogBackdrop} />
            </TouchableWithoutFeedback>
            <View style={styles.inlineDialogCard}>
              <View style={styles.inlineDialogIcon}>
                <Ionicons
                  name={
                    expiredPrompt?.mode === 'deleted'
                      ? 'person-remove-outline'
                      : 'log-in-outline'
                  }
                  size={26}
                  color={colors.textPrimary}
                />
              </View>
              <Text style={styles.inlineDialogTitle}>
                {expiredPrompt?.mode === 'deleted' ? 'Account removed' : 'Sign in again'}
              </Text>
              <Text style={styles.inlineDialogMsg}>
                {expiredPrompt?.mode === 'deleted'
                  ? `${sanitizeDisplayName(
                      expiredPrompt.fullName,
                      'This account'
                    )} is no longer available and has been removed from this device.`
                  : `Please sign in again to continue as ${sanitizeDisplayName(
                      expiredPrompt?.fullName,
                      'this account'
                    )}.`}
              </Text>
              <View style={styles.inlineDialogBtns}>
                {expiredPrompt?.mode === 'deleted' ? (
                  <TouchableOpacity
                    style={styles.dialogPrimaryBtn}
                    activeOpacity={0.85}
                    onPress={() => {
                      triggerHaptic();
                      setExpiredPrompt(null);
                    }}
                  >
                    <Text style={styles.dialogPrimaryBtnText}>OK</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.dialogPrimaryBtn}
                      activeOpacity={0.85}
                      onPress={() => {
                        const phone = expiredPrompt?.phone || null;
                        setExpiredPrompt(null);
                        triggerHaptic();
                        onReverifyAccount(phone);
                      }}
                    >
                      <Text style={styles.dialogPrimaryBtnText}>Sign In</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dialogSecondaryBtn}
                      activeOpacity={0.85}
                      onPress={() => {
                        triggerHaptic();
                        setExpiredPrompt(null);
                      }}
                    >
                      <Text style={styles.dialogSecondaryBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          </View>
        )}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    overlayRoot: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 340,
      elevation: 340,
      justifyContent: 'flex-end',
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.backdrop,
    },
    sheet: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: 10,
      paddingHorizontal: 18,
      maxHeight: '78%',
      borderTopWidth: isDark ? 1 : 0,
      borderColor: colors.border,
      ...Platform.select({
        ios: {
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.14,
          shadowRadius: 16,
        },
        android: {
          elevation: 14,
        },
      }),
    },
    handlePill: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 14,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 18,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
      textAlign: 'center',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 12,
      backgroundColor: colors.dangerBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      marginBottom: 10,
    },
    errorBannerText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.danger,
    },
    accountsList: {
      flexGrow: 0,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: 14,
      marginBottom: 4,
    },
    accountRowActive: {
      backgroundColor: colors.surface,
    },
    avatarWrap: {
      width: 46,
      height: 46,
      borderRadius: 23,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      marginRight: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarImg: {
      width: 46,
      height: 46,
      borderRadius: 23,
    },
    accountInfo: {
      flex: 1,
      marginRight: 10,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    accountName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 15,
      height: 15,
    },
    accountPhone: {
      fontSize: 12.5,
      color: colors.textMuted,
      marginTop: 2,
    },
    rowRight: {
      minWidth: 28,
      alignItems: 'flex-end',
      justifyContent: 'center',
    },
    activeCheckCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadBadge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: 6,
      backgroundColor: '#EF4444',
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadBadgeText: {
      color: '#FFFFFF',
      fontSize: 11.5,
      fontWeight: '800',
    },
    addAccountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      paddingHorizontal: 10,
      marginTop: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    addIconCircle: {
      width: 46,
      height: 46,
      borderRadius: 23,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    addAccountText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    limitNoteWrap: {
      marginTop: 6,
      paddingTop: 10,
      paddingBottom: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      alignItems: 'center',
    },
    limitNoteText: {
      fontSize: 12.5,
      color: colors.textMuted,
      fontWeight: '500',
    },
    inlineDialogOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 28,
      zIndex: 50,
    },
    inlineDialogBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    inlineDialogCard: {
      width: '100%',
      maxWidth: 330,
      backgroundColor: colors.surfaceElevated,
      borderRadius: 22,
      paddingTop: 24,
      paddingBottom: 18,
      paddingHorizontal: 20,
      alignItems: 'center',
      borderWidth: isDark ? 1 : 0,
      borderColor: colors.border,
    },
    inlineDialogIcon: {
      width: 54,
      height: 54,
      borderRadius: 27,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 14,
    },
    inlineDialogTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: 8,
    },
    inlineDialogMsg: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 20,
    },
    inlineDialogBtns: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    dialogPrimaryBtn: {
      flex: 1,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dialogPrimaryBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.primaryText,
    },
    dialogSecondaryBtn: {
      flex: 1,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.bg,
      borderWidth: 1.5,
      borderColor: colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dialogSecondaryBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
  });
