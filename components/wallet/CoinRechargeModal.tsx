import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  CoinPackage,
  COIN_PACKAGES,
  COIN_EXCHANGE_CONFIG,
  PaymentNetwork,
} from '../../types/marketplace';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import {
  initiateMobileMoneyDeposit,
  subscribeToPaymentOrder,
  fetchPaymentOrderById,
} from '../../lib/commerce/walletService';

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

interface CoinRechargeModalProps {
  visible: boolean;
  onClose: () => void;
  sellerId?: string;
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

  const [selectedCoinPack, setSelectedCoinPack] = useState<CoinPackage>(
    initialPack || COIN_PACKAGES[1]
  );
  const [isCustomAmount, setIsCustomAmount] = useState(false);
  const [customTzsInput, setCustomTzsInput] = useState('');
  const [rechargeProvider, setRechargeProvider] = useState<string | null>(null);
  const [rechargePhone, setRechargePhone] = useState('');
  const [isPhoneFocused, setIsPhoneFocused] = useState(false);
  const [isProcessingRecharge, setIsProcessingRecharge] = useState(false);
  const [paymentStage, setPaymentStage] = useState<'form' | 'awaiting_pin' | 'success' | 'failed'>('form');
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
    if (visible && initialPack) {
      setSelectedCoinPack(initialPack);
      setIsCustomAmount(false);
      setCustomTzsInput('');
    }
  }, [visible, initialPack]);

  // Live Realtime + 4s fallback polling while awaiting USSD PIN confirmation
  useEffect(() => {
    if (!visible || paymentStage !== 'awaiting_pin' || !pendingOrder?.orderId) {
      return;
    }

    const handleOrderUpdate = (status: string, failureReason?: string | null) => {
      if (completedRef.current) return;
      if (status === 'completed') {
        completedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setCreditedCoins(pendingOrder.coinsToCredit);
        setPaymentStage('success');
        onRechargeSuccess?.(pendingOrder.coinsToCredit);
        onRefreshWallet?.();
      } else if (status === 'failed' || status === 'expired') {
        completedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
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

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  // Derived active amount & coins (Preset vs. Custom)
  const parsedCustomTzs = parseInt(customTzsInput.replace(/[^0-9]/g, ''), 10) || 0;
  const activeTzsAmount = isCustomAmount ? parsedCustomTzs : selectedCoinPack.priceNum;
  const activeCoinsAmount = isCustomAmount
    ? Math.floor(parsedCustomTzs / COIN_EXCHANGE_CONFIG.TZS_PER_COIN)
    : selectedCoinPack.coins;
  const activePackLabel = isCustomAmount ? 'Custom Recharge' : selectedCoinPack.name;

  const isAmountBelowMin =
    isCustomAmount &&
    customTzsInput.trim().length > 0 &&
    parsedCustomTzs < COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS;
  const isAmountValid = activeTzsAmount >= COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS && activeCoinsAmount > 0;

  const phoneDigits = rechargePhone.replace(/\D/g, '');
  const isPhoneValid = phoneDigits.length >= 9;

  const canPay = Boolean(rechargeProvider) && isAmountValid && isPhoneValid && !isProcessingRecharge;

  const handleClose = () => {
    triggerHaptic();
    onClose();
    completedRef.current = false;
    setPaymentStage('form');
    setPendingOrder(null);
    setPaymentError(null);
    setIsProcessingRecharge(false);
    setIsCheckingStatus(false);
    setRechargeProvider(null);
    setRechargePhone('');
    setIsPhoneFocused(false);
    setIsCustomAmount(false);
    setCustomTzsInput('');
    setCreditedCoins(0);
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
        setPaymentError(res.error || 'Could not send USSD prompt. Please try again.');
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
      setPaymentError(err?.message || 'Unexpected error while starting payment.');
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

  if (!visible) return null;

  const rechargeBody = (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style={colors.statusBar} />
        {/* Fixed Header */}
        <View
          style={[
            styles.rechargeFullHeader,
            { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.rechargeFullBackBtn}
            onPress={handleClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.rechargeFullTitle}>Recharge</Text>
          <View style={{ width: 40 }} />
        </View>

        {paymentStage === 'success' ? (
          <View style={styles.rechargeSuccessRoot}>
            {/* Optically Centered Hero Receipt */}
            <View style={styles.rechargeFullSuccessContainer}>
              <View style={styles.rechargeSuccessHalo}>
                <Ionicons name="checkmark-circle" size={56} color="#059669" />
              </View>

              <Text style={styles.rechargeSuccessTitle}>Recharge Successful!</Text>
              <Text style={styles.rechargeSuccessSub}>
                +{creditedCoins.toLocaleString('en-US')} Coins added to your NIA wallet
              </Text>

              {/* Signature Obsidian Receipt & Updated Balance Card */}
              <View style={styles.rechargeSuccessBalanceCard}>
                <Text style={styles.rechargeSuccessBalanceLabel}>UPDATED BALANCE</Text>
                <View style={styles.rechargeSuccessBalanceRow}>
                  <NiaCoinIcon size={28} style={{ marginRight: 8 }} />
                  <Text style={styles.rechargeSuccessBalanceValue}>
                    {coinsBalance.toLocaleString('en-US')}
                  </Text>
                </View>

                <View style={styles.rechargeSuccessDivider} />

                <View style={styles.rechargeReceiptMetaRow}>
                  <View style={styles.rechargeReceiptMetaCol}>
                    <Text style={styles.rechargeReceiptMetaLabel}>Amount Paid</Text>
                    <Text style={styles.rechargeReceiptMetaVal}>
                      {(pendingOrder?.amountTzs || activeTzsAmount).toLocaleString('en-US')} TZS
                    </Text>
                  </View>
                  <View style={[styles.rechargeReceiptMetaCol, { alignItems: 'flex-end' }]}>
                    <Text style={styles.rechargeReceiptMetaLabel}>Method</Text>
                    <Text style={styles.rechargeReceiptMetaVal}>
                      {pendingOrder?.provider || rechargeProvider || 'Mobile Money'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Clean Bottom Pinned Done Button */}
            <View
              style={[
                styles.rechargeSuccessFooter,
                { paddingBottom: Math.max(insets.bottom, 20) },
              ]}
            >
              <TouchableOpacity
                style={styles.rechargeDoneBtn}
                onPress={handleClose}
                activeOpacity={0.88}
              >
                <Text style={styles.rechargeDoneBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : paymentStage === 'awaiting_pin' ? (
          <View style={styles.rechargeSuccessRoot}>
            <View style={styles.rechargeFullSuccessContainer}>
              <View
                style={[
                  styles.rechargeSuccessHalo,
                  { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border },
                ]}
              >
                <ActivityIndicator size="large" color={colors.textPrimary} />
              </View>

              <Text style={styles.rechargeSuccessTitle}>Check Your Phone</Text>
              <Text style={[styles.rechargeSuccessSub, { textAlign: 'center', paddingHorizontal: 16 }]}>
                A {pendingOrder?.provider || rechargeProvider} USSD prompt was sent to{' '}
                +{pendingOrder?.phone || rechargePhone}. Enter your Mobile Money PIN to complete payment.
              </Text>

              <View style={styles.rechargeSuccessBalanceCard}>
                <Text style={styles.rechargeSuccessBalanceLabel}>PENDING RECHARGE</Text>
                <View style={styles.rechargeSuccessBalanceRow}>
                  <NiaCoinIcon size={28} style={{ marginRight: 8 }} />
                  <Text style={styles.rechargeSuccessBalanceValue}>
                    +{(pendingOrder?.coinsToCredit || activeCoinsAmount).toLocaleString('en-US')}
                  </Text>
                </View>

                <View style={styles.rechargeSuccessDivider} />

                <View style={styles.rechargeReceiptMetaRow}>
                  <View style={styles.rechargeReceiptMetaCol}>
                    <Text style={styles.rechargeReceiptMetaLabel}>Amount</Text>
                    <Text style={styles.rechargeReceiptMetaVal}>
                      {(pendingOrder?.amountTzs || activeTzsAmount).toLocaleString('en-US')} TZS
                    </Text>
                  </View>
                  <View style={[styles.rechargeReceiptMetaCol, { alignItems: 'flex-end' }]}>
                    <Text style={styles.rechargeReceiptMetaLabel}>Reference</Text>
                    <Text style={[styles.rechargeReceiptMetaVal, { fontSize: 11.5 }]} numberOfLines={1}>
                      {pendingOrder?.reference || '—'}
                    </Text>
                  </View>
                </View>
              </View>

              <Text
                style={{
                  fontSize: 12,
                  color: colors.textSecondary,
                  textAlign: 'center',
                  marginTop: 14,
                  paddingHorizontal: 12,
                  lineHeight: 18,
                }}
              >
                Your wallet will update automatically within ~25 seconds after you confirm your PIN.
              </Text>
            </View>

            <View
              style={[
                styles.rechargeSuccessFooter,
                { paddingBottom: Math.max(insets.bottom, 20), gap: 10 },
              ]}
            >
              <TouchableOpacity
                style={styles.rechargeDoneBtn}
                onPress={handleManualStatusCheck}
                disabled={isCheckingStatus}
                activeOpacity={0.88}
              >
                {isCheckingStatus ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.rechargeDoneBtnText}>I&apos;ve Paid — Check Status</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  height: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                onPress={handleClose}
                activeOpacity={0.75}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  Close &amp; Wait in Background
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : paymentStage === 'failed' ? (
          <View style={styles.rechargeSuccessRoot}>
            <View style={styles.rechargeFullSuccessContainer}>
              <View
                style={[
                  styles.rechargeSuccessHalo,
                  { backgroundColor: 'rgba(220, 38, 38, 0.12)' },
                ]}
              >
                <Ionicons name="close-circle" size={56} color="#DC2626" />
              </View>

              <Text style={styles.rechargeSuccessTitle}>Payment Not Completed</Text>
              <Text style={[styles.rechargeSuccessSub, { textAlign: 'center', paddingHorizontal: 18 }]}>
                {paymentError || 'Your mobile money payment could not be completed. No coins were charged.'}
              </Text>
            </View>

            <View
              style={[
                styles.rechargeSuccessFooter,
                { paddingBottom: Math.max(insets.bottom, 20), gap: 10 },
              ]}
            >
              <TouchableOpacity
                style={styles.rechargeDoneBtn}
                onPress={() => {
                  triggerHaptic();
                  completedRef.current = false;
                  setPaymentError(null);
                  setPendingOrder(null);
                  setPaymentStage('form');
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.rechargeDoneBtnText}>Try Again</Text>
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
              contentContainerStyle={styles.rechargeFullScroll}
              keyboardShouldPersistTaps="handled"
            >
              {/* 1. Signature Obsidian Summary Card */}
              <View style={styles.rechargeHeroCard}>
                <View style={styles.rechargeHeroLeft}>
                  <NiaCoinIcon size={34} style={{ marginRight: 12 }} />
                  <View>
                    <Text style={styles.rechargeHeroCoins}>
                      {activeCoinsAmount.toLocaleString('en-US')} Coins
                    </Text>
                    <Text style={styles.rechargeHeroName}>{activePackLabel}</Text>
                  </View>
                </View>
                <View style={styles.rechargeHeroRight}>
                  <Text style={styles.rechargeHeroPrice}>
                    {activeTzsAmount.toLocaleString('en-US')} TZS
                  </Text>
                  <Text style={styles.rechargeHeroRate}>
                    1 Coin = {COIN_EXCHANGE_CONFIG.TZS_PER_COIN} TZS
                  </Text>
                </View>
              </View>

              {/* Quick Package Switcher */}
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.rechargeSectionLabel}>Choose Amount</Text>
                <TouchableOpacity
                  onPress={() => {
                    triggerHaptic();
                    setIsCustomAmount((prev) => !prev);
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={styles.customToggleText}>
                    {isCustomAmount ? 'Use Preset Packs' : 'Enter Custom Amount'}
                  </Text>
                </TouchableOpacity>
              </View>

              {isCustomAmount ? (
                <View style={styles.customAmountWrap}>
                  <View
                    style={[
                      styles.customInputBox,
                      isAmountBelowMin && styles.customInputBoxError,
                    ]}
                  >
                    <Text style={styles.customCurrencyPrefix}>TZS</Text>
                    <TextInput
                      style={styles.customAmountInput}
                      value={customTzsInput}
                      onChangeText={(txt) => setCustomTzsInput(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="number-pad"
                      placeholder={`Min. ${COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')}`}
                      placeholderTextColor="#94A3B8"
                      autoFocus
                    />
                    <Text style={styles.customCoinsPreview}>
                      = {activeCoinsAmount.toLocaleString('en-US')} Coins
                    </Text>
                  </View>
                  {isAmountBelowMin ? (
                    <Text style={styles.customErrorText}>
                      Minimum recharge is {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')} TZS ({COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS} Coins).
                    </Text>
                  ) : (
                    <Text style={styles.customHintText}>
                      Min. {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')} TZS ({COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS} Coins)
                    </Text>
                  )}
                </View>
              ) : (
                <>
                  <View style={styles.rechargeQuickSwitcherRow}>
                    {COIN_PACKAGES.map((pack) => {
                      const isSel = selectedCoinPack.id === pack.id;
                      return (
                        <TouchableOpacity
                          key={pack.id}
                          style={[
                            styles.rechargeQuickSwitchTile,
                            isSel && styles.rechargeQuickSwitchTileSelected,
                          ]}
                          onPress={() => {
                            triggerHaptic();
                            setSelectedCoinPack(pack);
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
                            <NiaCoinIcon size={14} style={{ marginRight: 4 }} />
                            <Text
                              style={[
                                styles.rechargeQuickSwitchCoins,
                                isSel && styles.rechargeQuickSwitchCoinsSelected,
                              ]}
                            >
                              {pack.coins.toLocaleString()}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.rechargeQuickSwitchPrice,
                              isSel && styles.rechargeQuickSwitchPriceSelected,
                            ]}
                          >
                            {pack.priceTzs} TZS
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={styles.rechargeRateNoteRow}>
                    <Ionicons name="information-circle-outline" size={14} color="#64748B" />
                    <Text style={styles.rechargeRateNoteText}>
                      Min. recharge: {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')} TZS ({COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS} Coins)
                    </Text>
                  </View>
                </>
              )}

              {/* 2. Mobile Money Selection (2x2 Grid with instant cached logos) */}
              <Text style={styles.rechargeSectionLabel}>Select Payment Method</Text>
              <View style={styles.rechargeNetworksGrid}>
                {PAYMENT_NETWORKS.map((prov) => {
                  const isSel = rechargeProvider === prov.id;
                  return (
                    <TouchableOpacity
                      key={prov.id}
                      style={[
                        styles.rechargeNetworkGridCard,
                        isSel && styles.rechargeNetworkGridCardSelected,
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        setRechargeProvider(prov.id);
                      }}
                      activeOpacity={0.7}
                    >
                      <Image
                        source={prov.logo}
                        style={styles.rechargeNetworkGridLogo}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        priority="high"
                        transition={0}
                      />

                      {isSel && (
                        <View style={styles.rechargeNetworkCheckBadge}>
                          <Ionicons name="checkmark-circle" size={18} color={colors.textPrimary} />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3. Phone Number Input (Revealed after selecting a network) */}
              {rechargeProvider !== null && (
                <View style={styles.rechargePhoneSectionWrap}>
                  <Text style={styles.rechargeSectionLabel}>
                    {rechargeProvider} Phone Number
                  </Text>
                  <View
                    style={[
                      styles.rechargeInputWrap,
                      isPhoneFocused && styles.rechargeInputWrapActive,
                    ]}
                  >
                    <View style={styles.phonePrefixChip}>
                      <Text style={styles.phonePrefixText}>🇹🇿 +255</Text>
                    </View>
                    <TextInput
                      style={styles.rechargeInput}
                      value={rechargePhone}
                      onChangeText={setRechargePhone}
                      keyboardType="phone-pad"
                      placeholder="07XX XXX XXX"
                      placeholderTextColor="#94A3B8"
                      maxLength={13}
                      onFocus={() => {
                        setIsPhoneFocused(true);
                        setTimeout(() => {
                          rechargeScrollRef.current?.scrollToEnd({ animated: true });
                        }, 150);
                      }}
                      onBlur={() => {
                        setIsPhoneFocused(false);
                      }}
                    />
                    {isPhoneValid && (
                      <Ionicons name="checkmark-circle" size={18} color="#059669" />
                    )}
                  </View>
                  <Text style={styles.rechargeInputHint}>
                    A {rechargeProvider} USSD PIN prompt will be sent to{' '}
                    {rechargePhone.trim() ? rechargePhone.trim() : 'this number'}.
                  </Text>
                </View>
              )}

              {/* 4. Non-Refundable Notice */}
              <View style={styles.rechargeNoticeBox}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={17}
                  color="#64748B"
                  style={{ marginRight: 8, marginTop: 1 }}
                />
                <Text style={styles.rechargeNoticeText}>
                  Coins are instant store credits for post boosting and merchant verification. Unspent coins never expire.
                </Text>
              </View>
            </ScrollView>

            {/* STICKY BOTTOM CHECKOUT BAR */}
            <View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={[styles.stickyPayBtn, !canPay && styles.stickyPayBtnDisabled]}
                onPress={handleConfirmRecharge}
                disabled={!canPay}
                activeOpacity={0.88}
              >
                {isProcessingRecharge ? (
                  <View style={styles.processingRow}>
                    <ActivityIndicator color={colors.primaryText} size="small" />
                    <Text style={styles.stickyPayBtnText}>Sending USSD prompt...</Text>
                  </View>
                ) : (
                  <Text style={styles.stickyPayBtnText}>
                    {isAmountValid
                      ? `Pay ${activeTzsAmount.toLocaleString('en-US')} TZS`
                      : `Min. ${COIN_EXCHANGE_CONFIG.MIN_RECHARGE_TZS.toLocaleString('en-US')} TZS`}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        )}
      </View>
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
          zIndex: 500,
          elevation: 500,
        }}
      >
        {rechargeBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      {rechargeBody}
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  rechargeFullHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: colors.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    zIndex: 100,
  },
  rechargeFullBackBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  rechargeFullTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  rechargeFullScroll: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 28,
  },
  rechargeHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.heroCardBg,
    borderRadius: 18,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rechargeHeroLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  rechargeHeroCoins: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  rechargeHeroName: {
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.68)',
    marginTop: 2,
    fontWeight: '600',
  },
  rechargeHeroRight: {
    alignItems: 'flex-end',
  },
  rechargeHeroPrice: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  rechargeHeroRate: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.62)',
    marginTop: 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  rechargeSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  customToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
    textDecorationLine: 'underline',
    marginBottom: 10,
  },
  customAmountWrap: {
    marginBottom: 18,
  },
  customInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
    paddingHorizontal: 14,
    height: 52,
    gap: 8,
  },
  customInputBoxError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  customCurrencyPrefix: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  customAmountInput: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  customCoinsPreview: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  customErrorText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.danger,
    marginTop: 6,
    marginLeft: 2,
  },
  customHintText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 6,
    marginLeft: 2,
  },
  rechargeQuickSwitcherRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  rechargeQuickSwitchTile: {
    flex: 1,
    backgroundColor: colors.cardBg,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
  },
  rechargeQuickSwitchTileSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  rechargeQuickSwitchCoins: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  rechargeQuickSwitchCoinsSelected: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  rechargeQuickSwitchPrice: {
    fontSize: 10.5,
    color: colors.textMuted,
    marginTop: 1,
  },
  rechargeQuickSwitchPriceSelected: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  rechargeRateNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 18,
    paddingHorizontal: 2,
  },
  rechargeRateNoteText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
    flex: 1,
  },
  rechargeNetworksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 18,
  },
  rechargeNetworkGridCard: {
    width: '48.4%',
    height: 72,
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 8,
  },
  rechargeNetworkGridCardSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  rechargeNetworkGridLogo: {
    width: '80%',
    height: 38,
  },
  rechargeNetworkCheckBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
  },
  rechargePhoneSectionWrap: {
    marginBottom: 18,
  },
  rechargeInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 12,
    height: 52,
    gap: 10,
  },
  rechargeInputWrapActive: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  phonePrefixChip: {
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  phonePrefixText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  rechargeInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: 0.4,
  },
  rechargeInputHint: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 6,
    marginLeft: 2,
  },
  rechargeNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 13,
  },
  rechargeNoticeText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  stickyFooter: {
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  stickyPayBtn: {
    backgroundColor: colors.primaryBg,
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyPayBtnDisabled: {
    opacity: 0.42,
  },
  stickyPayBtnText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '800',
  },
  processingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rechargeSuccessRoot: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: colors.bg,
  },
  rechargeFullSuccessContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  rechargeSuccessHalo: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  rechargeSuccessTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  rechargeSuccessSub: {
    fontSize: 14.5,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
  },
  rechargeSuccessBalanceCard: {
    width: '100%',
    backgroundColor: colors.heroCardBg,
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rechargeSuccessBalanceLabel: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.62)',
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  rechargeSuccessBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  rechargeSuccessBalanceValue: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  rechargeSuccessDivider: {
    width: '100%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginVertical: 16,
  },
  rechargeReceiptMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rechargeReceiptMetaCol: {
    flex: 1,
  },
  rechargeReceiptMetaLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.58)',
    marginBottom: 2,
  },
  rechargeReceiptMetaVal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  rechargeSuccessFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: colors.bg,
  },
  rechargeDoneBtn: {
    width: '100%',
    backgroundColor: colors.primaryBg,
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rechargeDoneBtnText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '800',
  },
});
