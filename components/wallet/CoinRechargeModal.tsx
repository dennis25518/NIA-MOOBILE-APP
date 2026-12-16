import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  COIN_EXCHANGE_CONFIG,
  COIN_PACKAGES,
  CoinPackage,
  PaymentNetwork,
} from '../../types/marketplace';
import { ThemeColors, useTheme } from '../../lib/core/themeContext';
import {
  fetchPaymentOrderById,
  initiateMobileMoneyDeposit,
  subscribeToPaymentOrder,
} from '../../lib/commerce/walletService';
import { SlidePageOverlay } from '../common/SlidePageOverlay';

const NIA_COIN_SVG = require('../../assets/coin.svg');

const NiaCoinIcon: React.FC<{ size?: number; style?: any; opacity?: number }> = ({
  size = 20,
  style,
  opacity,
}) => (
  <Image
    source={NIA_COIN_SVG}
    style={[
      {
        width: size,
        height: size,
        ...(opacity !== undefined ? { opacity } : {}),
      },
      style,
    ]}
    contentFit="contain"
    cachePolicy="memory-disk"
    priority="high"
    transition={0}
  />
);

const PAYMENT_NETWORKS: PaymentNetwork[] = [
  { id: 'M-Pesa', logo: require('../../assets/mobile networks/Vodacom.svg') },
  { id: 'Tigo Pesa', logo: require('../../assets/mobile networks/YAS.svg') },
  { id: 'Airtel Money', logo: require('../../assets/mobile networks/Airtel.svg') },
  { id: 'Halopesa', logo: require('../../assets/mobile networks/Halotel.svg') },
];

const RECHARGE_PACKS = COIN_PACKAGES.filter((p) => p.id !== 'pack_super').slice(0, 3);

function formatLocalTzPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('255') && digits.length >= 12) {
    return `0${digits.slice(3, 12)}`;
  }
  if (digits.startsWith('0')) {
    return digits.slice(0, 10);
  }
  if (digits.length === 9) {
    return `0${digits}`;
  }
  return digits.slice(0, 10);
}

function detectTzNetworkFromPhone(raw: string): string | null {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('255')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length < 2) return null;
  const prefix = digits.slice(0, 2);
  if (['74', '75', '76', '79'].includes(prefix)) return 'M-Pesa';
  if (['65', '67', '71', '77'].includes(prefix)) return 'Tigo Pesa';
  if (['68', '69', '78'].includes(prefix)) return 'Airtel Money';
  if (['61', '62'].includes(prefix)) return 'Halopesa';
  return null;
}

interface CoinRechargeModalProps {
  visible: boolean;
  onClose: () => void;
  sellerId?: string;
  sellerPhone?: string | null;
  coinsBalance: number;
  initialPack?: CoinPackage | null;
  onRechargeSuccess?: (addedCoins: number) => void;
  onRefreshWallet?: () => Promise<void> | void;
  inline?: boolean;
}

export const CoinRechargeModal: React.FC<CoinRechargeModalProps> = ({
  visible,
  onClose,
  sellerId,
  sellerPhone,
  coinsBalance,
  initialPack = null,
  onRechargeSuccess,
  onRefreshWallet,
  inline = false,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const rechargeScrollRef = useRef<any>(null);
  const amountInputRef = useRef<any>(null);

  const [amountTzsInput, setAmountTzsInput] = useState<string>(
    initialPack ? String(initialPack.priceNum) : ''
  );
  const [rechargeProvider, setRechargeProvider] = useState<string | null>(() => {
    const prefilled = formatLocalTzPhone(sellerPhone);
    return detectTzNetworkFromPhone(prefilled);
  });
  const [providerLockedManually, setProviderLockedManually] = useState(false);
  const [rechargePhone, setRechargePhone] = useState<string>(() =>
    formatLocalTzPhone(sellerPhone)
  );
  const [isPhoneFocused, setIsPhoneFocused] = useState(false);
  const [isProcessingRecharge, setIsProcessingRecharge] = useState(false);
  const [paymentStage, setPaymentStage] = useState<
    'form' | 'awaiting_pin' | 'success' | 'failed'
  >('form');
  const [pendingOrder, setPendingOrder] = useState<{
    orderId: string;
    reference: string;
    phone: string;
    amountTzs: number;
    coinsToCredit: number;
    provider: string;
  } | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [creditedCoins, setCreditedCoins] = useState(0);
  const completedRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    completedRef.current = false;
    setPaymentStage('form');
    setPendingOrder(null);
    setPaymentError(null);
    setIsProcessingRecharge(false);
    setIsCheckingStatus(false);
    setCreditedCoins(0);

    if (initialPack) {
      setAmountTzsInput(String(initialPack.priceNum));
    } else {
      setAmountTzsInput('');
    }

    const prefilledPhone = formatLocalTzPhone(sellerPhone);
    setRechargePhone(prefilledPhone);
    setProviderLockedManually(false);
    setRechargeProvider(detectTzNetworkFromPhone(prefilledPhone));

    if (!initialPack) {
      const focusTimer = setTimeout(() => {
        amountInputRef.current?.focus();
      }, 240);
      return () => clearTimeout(focusTimer);
    }
  }, [visible, initialPack, sellerPhone]);

  // Live Realtime + 4s fallback polling while awaiting USSD PIN confirmation
  useEffect(() => {
    if (!visible || paymentStage !== 'awaiting_pin' || !pendingOrder?.orderId) {
      return;
    }

    const handleOrderUpdate = (status: string, failureReason?: string | null) => {
      if (completedRef.current) return;
      if (status === 'completed') {
        completedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
        setCreditedCoins(pendingOrder.coinsToCredit);
        setPaymentStage('success');
        onRechargeSuccess?.(pendingOrder.coinsToCredit);
        onRefreshWallet?.();
      } else if (status === 'failed' || status === 'expired') {
        completedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
          () => {}
        );
        setPaymentError(
          failureReason ||
            (status === 'expired'
              ? 'The USSD prompt expired before your PIN was entered.'
              : 'Mobile money payment was cancelled or declined.')
        );
        setPaymentStage('failed');
      }
    };

    const unsubscribe = subscribeToPaymentOrder(pendingOrder.orderId, (updated) => {
      handleOrderUpdate(updated.status, updated.failure_reason);
    });

    const pollInterval = setInterval(async () => {
      const latest = await fetchPaymentOrderById(pendingOrder.orderId);
      if (latest) {
        handleOrderUpdate(latest.status, latest.failure_reason);
      }
    }, 4000);

    return () => {
      unsubscribe();
      clearInterval(pollInterval);
    };
  }, [visible, paymentStage, pendingOrder, onRechargeSuccess, onRefreshWallet]);

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const activeTzsAmount =
    parseInt(amountTzsInput.replace(/[^0-9]/g, ''), 10) || 0;
  const activeCoinsAmount = Math.floor(
    activeTzsAmount / COIN_EXCHANGE_CONFIG.TZS_PER_COIN
  );
  const formattedDisplayAmount =
    activeTzsAmount > 0 ? activeTzsAmount.toLocaleString('en-US') : '';

  const isAmountBelowMin =
    amountTzsInput.trim().length > 0 &&
    activeTzsAmount < COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS;
  const isAmountValid =
    activeTzsAmount >= COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS &&
    activeCoinsAmount > 0;

  const phoneDigits = rechargePhone.replace(/\D/g, '');
  const isPhoneValid = phoneDigits.length >= 9;

  const canPay =
    Boolean(rechargeProvider) &&
    isAmountValid &&
    isPhoneValid &&
    !isProcessingRecharge;

  const handleClose = () => {
    triggerHaptic();
    onClose();
  };

  const handlePhoneChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, 12);
    setRechargePhone(cleaned);
    if (!providerLockedManually) {
      const detected = detectTzNetworkFromPhone(cleaned);
      if (detected) {
        setRechargeProvider(detected);
      }
    }
  };

  const handleConfirmRecharge = async () => {
    if (!canPay || !rechargeProvider) return;
    if (!sellerId) {
      setPaymentError('Please sign in to recharge your wallet.');
      setPaymentStage('failed');
      return;
    }

    triggerHaptic();
    completedRef.current = false;
    setPaymentError(null);
    setIsProcessingRecharge(true);

    try {
      const res = await initiateMobileMoneyDeposit({
        sellerId,
        amountTzs: activeTzsAmount,
        phone: rechargePhone,
        provider: rechargeProvider,
      });

      if (!res.ok || !res.orderId || !res.reference) {
        setPaymentError(
          res.error || 'Could not send USSD prompt. Please try again.'
        );
        setPaymentStage('failed');
        return;
      }

      setPendingOrder({
        orderId: res.orderId,
        reference: res.reference,
        phone: res.phone || rechargePhone,
        amountTzs: res.amountTzs || activeTzsAmount,
        coinsToCredit: res.coinsToCredit || activeCoinsAmount,
        provider: res.provider || rechargeProvider,
      });
      setPaymentStage('awaiting_pin');
    } catch (err: any) {
      setPaymentError(
        err?.message || 'Unexpected error while starting payment.'
      );
      setPaymentStage('failed');
    } finally {
      setIsProcessingRecharge(false);
    }
  };

  const handleManualStatusCheck = async () => {
    if (!pendingOrder?.orderId || isCheckingStatus) return;
    triggerHaptic();
    setIsCheckingStatus(true);
    try {
      const latest = await fetchPaymentOrderById(pendingOrder.orderId);
      if (latest?.status === 'completed' && !completedRef.current) {
        completedRef.current = true;
        setCreditedCoins(pendingOrder.coinsToCredit);
        setPaymentStage('success');
        onRechargeSuccess?.(pendingOrder.coinsToCredit);
        onRefreshWallet?.();
      } else if (latest?.status === 'failed' || latest?.status === 'expired') {
        completedRef.current = true;
        setPaymentError(latest.failure_reason || 'Payment was not completed.');
        setPaymentStage('failed');
      }
    } finally {
      setIsCheckingStatus(false);
    }
  };

  return (
    <SlidePageOverlay
      visible={visible}
      onClose={handleClose}
      zIndex={inline ? 500 : 295}
      disableEdgeSwipe={isProcessingRecharge}
    >
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style={colors.statusBar} />

        {/* Minimal Header Bar */}
        <View
          style={[
            styles.headerBar,
            { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.headerBackBtn}
            onPress={handleClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={23} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Add Coins</Text>
          <View style={styles.headerSideSpacer} />
        </View>

        {paymentStage === 'success' ? (
          <View style={styles.stageRoot}>
            <View style={styles.stageBody}>
              <View style={styles.stageHeroCenter}>
                <View style={[styles.stageHalo, styles.stageHaloSuccess]}>
                  <Ionicons name="checkmark" size={32} color="#059669" />
                </View>
                <Text style={styles.stageTitle}>Coins Added</Text>
                <Text style={styles.stageBigAmountPositive}>
                  +{creditedCoins.toLocaleString('en-US')} Coins
                </Text>
              </View>

              <View style={styles.stageDetailsList}>
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Updated Balance</Text>
                  <Text style={styles.stageDetailValue}>
                    {coinsBalance.toLocaleString('en-US')} Coins
                  </Text>
                </View>
                <View style={styles.stageDetailDivider} />
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Amount Paid</Text>
                  <Text style={styles.stageDetailValue}>
                    {(pendingOrder?.amountTzs || activeTzsAmount).toLocaleString(
                      'en-US'
                    )}{' '}
                    TZS
                  </Text>
                </View>
                <View style={styles.stageDetailDivider} />
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Method</Text>
                  <Text style={styles.stageDetailValue}>
                    {pendingOrder?.provider || rechargeProvider || 'Mobile Money'}
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 20) },
              ]}
            >
              <TouchableOpacity
                style={styles.primaryPillBtn}
                onPress={handleClose}
                activeOpacity={0.86}
              >
                <Text style={styles.primaryPillBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : paymentStage === 'awaiting_pin' ? (
          <View style={styles.stageRoot}>
            <View style={styles.stageBody}>
              <View style={styles.stageHeroCenter}>
                <View style={[styles.stageHalo, styles.stageHaloPending]}>
                  <ActivityIndicator size="large" color={colors.textPrimary} />
                </View>
                <Text style={styles.stageTitle}>Check your phone</Text>
                <Text style={styles.stageSubtitle}>
                  Enter your {pendingOrder?.provider || rechargeProvider} PIN sent to{' '}
                  {pendingOrder?.phone || rechargePhone}
                </Text>
                <Text style={styles.stageBigAmount}>
                  +{(pendingOrder?.coinsToCredit || activeCoinsAmount).toLocaleString(
                    'en-US'
                  )}{' '}
                  Coins
                </Text>
              </View>

              <View style={styles.stageDetailsList}>
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Amount</Text>
                  <Text style={styles.stageDetailValue}>
                    {(pendingOrder?.amountTzs || activeTzsAmount).toLocaleString(
                      'en-US'
                    )}{' '}
                    TZS
                  </Text>
                </View>
                <View style={styles.stageDetailDivider} />
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Method</Text>
                  <Text style={styles.stageDetailValue}>
                    {pendingOrder?.provider || rechargeProvider || 'Mobile Money'}
                  </Text>
                </View>
                <View style={styles.stageDetailDivider} />
                <View style={styles.stageDetailRow}>
                  <Text style={styles.stageDetailLabel}>Reference</Text>
                  <Text
                    style={styles.stageDetailValue}
                    numberOfLines={1}
                  >
                    {pendingOrder?.reference || '—'}
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 20), gap: 8 },
              ]}
            >
              <TouchableOpacity
                style={styles.primaryPillBtn}
                onPress={handleManualStatusCheck}
                disabled={isCheckingStatus}
                activeOpacity={0.86}
              >
                {isCheckingStatus ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.primaryPillBtnText}>
                    I&apos;ve Paid — Check Status
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.quietTextBtn}
                onPress={handleClose}
                activeOpacity={0.75}
              >
                <Text style={styles.quietTextBtnLabel}>
                  Close &amp; Wait in Background
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : paymentStage === 'failed' ? (
          <View style={styles.stageRoot}>
            <View style={[styles.stageBody, { justifyContent: 'center' }]}>
              <View style={styles.stageHeroCenter}>
                <View style={[styles.stageHalo, styles.stageHaloFailed]}>
                  <Ionicons name="close" size={32} color={colors.danger} />
                </View>
                <Text style={styles.stageTitle}>Payment Not Completed</Text>
                <Text style={styles.stageSubtitle}>
                  {paymentError ||
                    'Your mobile money payment could not be completed. No coins were charged.'}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 20) },
              ]}
            >
              <TouchableOpacity
                style={styles.primaryPillBtn}
                onPress={() => {
                  triggerHaptic();
                  completedRef.current = false;
                  setPaymentError(null);
                  setPendingOrder(null);
                  setPaymentStage('form');
                }}
                activeOpacity={0.86}
              >
                <Text style={styles.primaryPillBtnText}>Try Again</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <KeyboardAvoidingView
            behavior="padding"
            style={{ flex: 1 }}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 0}
          >
            <ScrollView
              ref={rechargeScrollRef}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {/* 1. Open Minimalist Amount Hero */}
              <View style={styles.amountHeroSection}>
                <Text style={styles.amountHeroLabel}>Amount (TZS)</Text>

                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => amountInputRef.current?.focus()}
                  style={styles.amountInputRow}
                >
                  <TextInput
                    ref={amountInputRef}
                    style={styles.amountInputText}
                    value={formattedDisplayAmount}
                    onChangeText={(txt) =>
                      setAmountTzsInput(txt.replace(/[^0-9]/g, '').slice(0, 7))
                    }
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    selectionColor={colors.textPrimary}
                    caretHidden={false}
                    maxLength={9}
                  />
                  <Text style={styles.amountCurrencySuffix}>TZS</Text>
                </TouchableOpacity>

                <View style={styles.coinsEquivalentRow}>
                  <NiaCoinIcon size={16} style={{ marginRight: 5 }} />
                  <Text style={styles.coinsEquivalentText}>
                    +{activeCoinsAmount.toLocaleString('en-US')} Coins
                  </Text>
                </View>

                {isAmountBelowMin && (
                  <Text style={styles.amountErrorText}>
                    Minimum is{' '}
                    {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')}{' '}
                    TZS
                  </Text>
                )}

                {/* 3 Sleek Quick-Fill Pills */}
                <View style={styles.quickPacksRow}>
                  {RECHARGE_PACKS.map((pack) => {
                    const isSelected = activeTzsAmount === pack.priceNum;
                    return (
                      <TouchableOpacity
                        key={pack.id}
                        style={[
                          styles.quickPackPill,
                          isSelected && styles.quickPackPillSelected,
                        ]}
                        onPress={() => {
                          triggerHaptic();
                          Keyboard.dismiss();
                          setAmountTzsInput(String(pack.priceNum));
                        }}
                        activeOpacity={0.75}
                      >
                        <View style={styles.quickPackTop}>
                          <NiaCoinIcon size={13} style={{ marginRight: 4 }} />
                          <Text
                            style={[
                              styles.quickPackCoins,
                              isSelected && styles.quickPackCoinsSelected,
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {pack.coins.toLocaleString()}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.quickPackPrice,
                            isSelected && styles.quickPackPriceSelected,
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {pack.priceTzs} TZS
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sectionDivider} />

              {/* 2. Single 4-Logo Horizontal Network Strip */}
              <Text style={styles.sectionLabel}>Mobile Money</Text>
              <View style={styles.networksRow}>
                {PAYMENT_NETWORKS.map((prov) => {
                  const isSel = rechargeProvider === prov.id;
                  return (
                    <TouchableOpacity
                      key={prov.id}
                      style={[
                        styles.networkTile,
                        isSel && styles.networkTileSelected,
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        setProviderLockedManually(true);
                        setRechargeProvider(prov.id);
                      }}
                      activeOpacity={0.75}
                    >
                      <Image
                        source={prov.logo}
                        style={styles.networkLogo}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        priority="high"
                        transition={0}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3. Pre-Filled Clean Phone Number Input */}
              <Text style={[styles.sectionLabel, { marginTop: 22 }]}>
                Phone Number
              </Text>
              <View
                style={[
                  styles.phoneInputWrap,
                  isPhoneFocused && styles.phoneInputWrapActive,
                ]}
              >
                <Text style={styles.phonePrefixText}>+255</Text>
                <View style={styles.phonePrefixDivider} />
                <TextInput
                  style={styles.phoneInput}
                  value={rechargePhone}
                  onChangeText={handlePhoneChange}
                  keyboardType="phone-pad"
                  placeholder="07XX XXX XXX"
                  placeholderTextColor={colors.textMuted}
                  maxLength={12}
                  onFocus={() => {
                    setIsPhoneFocused(true);
                    setTimeout(() => {
                      rechargeScrollRef.current?.scrollToEnd({
                        animated: true,
                      });
                    }, 150);
                  }}
                  onBlur={() => setIsPhoneFocused(false)}
                />
                {isPhoneValid && (
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color="#059669"
                    style={{ marginRight: rechargePhone.length > 0 ? 6 : 0 }}
                  />
                )}
                {rechargePhone.length > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic();
                      setRechargePhone('');
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name="close-circle"
                      size={17}
                      color={colors.textMuted}
                    />
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>

            {/* Sticky Bottom CTA */}
            <View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.primaryPillBtn,
                  !canPay && styles.primaryPillBtnDisabled,
                ]}
                onPress={handleConfirmRecharge}
                disabled={!canPay}
                activeOpacity={0.86}
              >
                {isProcessingRecharge ? (
                  <View style={styles.processingRow}>
                    <ActivityIndicator
                      color={colors.primaryText}
                      size="small"
                    />
                    <Text style={styles.primaryPillBtnText}>
                      Sending prompt...
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.primaryPillBtnText}>
                    {isAmountValid
                      ? `Pay ${activeTzsAmount.toLocaleString('en-US')} TZS`
                      : `Min. ${COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString(
                          'en-US'
                        )} TZS`}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        )}
      </View>
    </SlidePageOverlay>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    headerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 12,
      backgroundColor: colors.bg,
    },
    headerBackBtn: {
      width: 40,
      height: 36,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    headerSideSpacer: {
      width: 40,
    },
    scrollContent: {
      paddingHorizontal: 18,
      paddingBottom: 32,
    },

    /* Open Minimalist Amount Hero */
    amountHeroSection: {
      alignItems: 'center',
      paddingTop: 18,
      paddingBottom: 20,
    },
    amountHeroLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 8,
    },
    amountInputRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'center',
    },
    amountInputText: {
      fontSize: 42,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -1,
      minWidth: 70,
      textAlign: 'center',
      paddingVertical: 0,
      fontVariant: ['tabular-nums'],
    },
    amountCurrencySuffix: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textMuted,
      marginLeft: 6,
    },
    coinsEquivalentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    coinsEquivalentText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    amountErrorText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.danger,
      marginTop: 8,
    },
    quickPacksRow: {
      flexDirection: 'row',
      gap: 8,
      width: '100%',
      marginTop: 20,
    },
    quickPackPill: {
      flex: 1,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 10,
      paddingHorizontal: 6,
      alignItems: 'center',
    },
    quickPackPillSelected: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    quickPackTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    quickPackCoins: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    quickPackCoinsSelected: {
      color: colors.primaryText,
    },
    quickPackPrice: {
      fontSize: 10.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    quickPackPriceSelected: {
      color: colors.primaryText,
      opacity: 0.78,
    },

    sectionDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginBottom: 20,
    },
    sectionLabel: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 12,
    },

    /* Single Horizontal 4-Network Strip */
    networksRow: {
      flexDirection: 'row',
      gap: 8,
    },
    networkTile: {
      flex: 1,
      height: 58,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    networkTileSelected: {
      backgroundColor: colors.bg,
      borderWidth: 2,
      borderColor: colors.textPrimary,
    },
    networkLogo: {
      width: '82%',
      height: 26,
    },

    /* Clean Pre-filled Phone Input */
    phoneInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 52,
      backgroundColor: colors.inputBg,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      paddingHorizontal: 14,
    },
    phoneInputWrapActive: {
      borderColor: colors.textPrimary,
    },
    phonePrefixText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    phonePrefixDivider: {
      width: 1,
      height: 20,
      backgroundColor: colors.border,
      marginHorizontal: 12,
    },
    phoneInput: {
      flex: 1,
      fontSize: 15.5,
      fontWeight: '600',
      color: colors.textPrimary,
      paddingVertical: 0,
    },

    /* Sticky Footer */
    stickyFooter: {
      paddingHorizontal: 18,
      paddingTop: 12,
      backgroundColor: colors.bg,
    },
    primaryPillBtn: {
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryPillBtnDisabled: {
      opacity: 0.4,
    },
    primaryPillBtnText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    processingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    quietTextBtn: {
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quietTextBtnLabel: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,
    },

    /* Open-Canvas Stages (Awaiting PIN / Success / Failed) */
    stageRoot: {
      flex: 1,
    },
    stageBody: {
      flex: 1,
      paddingHorizontal: 20,
      paddingTop: 32,
    },
    stageHeroCenter: {
      alignItems: 'center',
      marginBottom: 28,
    },
    stageHalo: {
      width: 72,
      height: 72,
      borderRadius: 36,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 18,
    },
    stageHaloPending: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stageHaloSuccess: {
      backgroundColor: 'rgba(5, 150, 105, 0.12)',
    },
    stageHaloFailed: {
      backgroundColor: 'rgba(220, 38, 38, 0.12)',
    },
    stageTitle: {
      fontSize: 21,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
      textAlign: 'center',
      marginBottom: 6,
    },
    stageSubtitle: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      maxWidth: 300,
    },
    stageBigAmount: {
      fontSize: 32,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.8,
      marginTop: 14,
    },
    stageBigAmountPositive: {
      fontSize: 34,
      fontWeight: '800',
      color: colors.success,
      letterSpacing: -0.8,
      marginTop: 8,
    },
    stageDetailsList: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    stageDetailRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
    },
    stageDetailDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
    },
    stageDetailLabel: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    stageDetailValue: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      maxWidth: '62%',
      textAlign: 'right',
    },
  });
