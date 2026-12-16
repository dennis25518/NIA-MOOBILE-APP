import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  RefreshControl,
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
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  COIN_EXCHANGE_CONFIG,
  COIN_PACKAGES,
  CoinPackage,
  SUPPORTED_WALLET_CURRENCIES,
  WalletCurrency,
} from '../../../types/marketplace';
import { formatWalletTxDate, WalletTransaction } from '../../../lib/commerce/walletService';
import { WalletSkeleton } from '../../skeletons/WalletSkeleton';
import { ThemeColors, useTheme } from '../../../lib/core/themeContext';

const NIA_COIN_SVG = require('../../../assets/coin.svg');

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

interface WalletTabProps {
  coinsBalance: number;
  transactions?: WalletTransaction[];
  walletCurrency?: WalletCurrency;
  loading?: boolean;
  onOpenRecharge: (pack?: CoinPackage) => void;
  onOpenSettings: () => void;
  onRefresh?: () => Promise<void> | void;
  onBack?: () => void;
  onScroll?: (e: any) => void;
}

const getTxTypeLabel = (type?: string) => {
  switch (type) {
    case 'topup':
      return 'Coin Top-Up';
    case 'boost':
      return 'Listing Boost';
    case 'verification':
      return 'Verification';
    case 'refund':
      return 'Refund';
    case 'bonus':
      return 'Bonus Coins';
    default:
      return 'Transaction';
  }
};

export const WalletTab: React.FC<WalletTabProps> = ({
  coinsBalance,
  transactions = [],
  walletCurrency = 'TZS',
  loading = false,
  onOpenRecharge,
  onOpenSettings,
  onRefresh,
  onBack,
  onScroll,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [historyFilter, setHistoryFilter] = useState<
    'All' | 'topup' | 'boost' | 'verification'
  >('All');
  const [balanceHidden, setBalanceHidden] = useState(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);
  const [renderedTx, setRenderedTx] = useState<WalletTransaction | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  const receiptBackdropAnim = useRef(new Animated.Value(0)).current;
  const receiptSheetAnim = useRef(new Animated.Value(320)).current;

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (selectedTx) {
      setRenderedTx(selectedTx);
      setCopiedRef(false);
      receiptBackdropAnim.setValue(0);
      receiptSheetAnim.setValue(320);
      Animated.parallel([
        Animated.timing(receiptBackdropAnim, {
          toValue: 1,
          duration: 190,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(receiptSheetAnim, {
          toValue: 0,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (renderedTx) {
      Animated.parallel([
        Animated.timing(receiptBackdropAnim, {
          toValue: 0,
          duration: 150,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(receiptSheetAnim, {
          toValue: 320,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setRenderedTx(null);
          setCopiedRef(false);
        }
      });
    }
  }, [selectedTx, renderedTx, receiptBackdropAnim, receiptSheetAnim]);

  useEffect(() => {
    if (!selectedTx) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedTx(null);
      return true;
    });
    return () => sub.remove();
  }, [selectedTx]);

  const handlePullRefresh = async () => {
    if (!onRefresh || isPullRefreshing) return;
    triggerHaptic();
    setIsPullRefreshing(true);
    const minWait = new Promise((r) => setTimeout(r, 450));
    try {
      await Promise.all([Promise.resolve(onRefresh()), minWait]);
    } catch {
      await minWait;
    } finally {
      setIsPullRefreshing(false);
    }
  };

  const handleCopyReference = async (refText: string) => {
    triggerHaptic();
    try {
      await Clipboard.setStringAsync(refText);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {}
  };

  const activeCurrencyFlag =
    SUPPORTED_WALLET_CURRENCIES.find((c) => c.code === walletCurrency)?.flag ||
    '🇹🇿';

  const ratePerCoin =
    COIN_EXCHANGE_CONFIG.RATE_PER_COIN[walletCurrency] ??
    COIN_EXCHANGE_CONFIG.TZS_PER_COIN;
  const fiatValue = coinsBalance * ratePerCoin;
  const formattedFiatEquivalent =
    walletCurrency === 'USD'
      ? `≈ $${fiatValue.toFixed(2)}`
      : `≈ ${Math.round(fiatValue).toLocaleString('en-US')} ${walletCurrency}`;

  const filteredHistory = useMemo(
    () =>
      transactions.filter(
        (act) => historyFilter === 'All' || act.type === historyFilter
      ),
    [transactions, historyFilter]
  );

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <WalletSkeleton />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* 1. Minimal Header Bar: Back + Centered Title + Clean Currency Pill */}
      <View style={styles.walletHeaderBar}>
        {onBack ? (
          <TouchableOpacity
            style={styles.walletHeaderBackBtn}
            onPress={() => {
              triggerHaptic();
              onBack();
            }}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={23} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : (
          <View style={styles.walletHeaderSideSpacer} />
        )}

        <Text style={styles.walletHeaderTitle}>Wallet</Text>

        <TouchableOpacity
          style={styles.currencyPillBtn}
          onPress={() => {
            triggerHaptic();
            onOpenSettings();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.75}
        >
          <Text style={styles.currencyPillFlag}>{activeCurrencyFlag}</Text>
          <Text style={styles.currencyPillText}>{walletCurrency}</Text>
          <Ionicons name="chevron-down" size={13} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={isPullRefreshing}
              onRefresh={handlePullRefresh}
              tintColor={colors.textPrimary}
              colors={[colors.textPrimary]}
            />
          ) : undefined
        }
      >
        {/* 2. Open Minimalist Balance Hero (No Box) */}
        <View style={styles.heroCanvasSection}>
          <Text style={styles.heroBalanceLabel}>Balance</Text>

          <TouchableOpacity
            style={styles.heroBalanceTapRow}
            onPress={() => {
              triggerHaptic();
              setBalanceHidden((prev) => !prev);
            }}
            activeOpacity={0.7}
          >
            <NiaCoinIcon size={36} style={{ marginRight: 10 }} />
            <Text style={styles.heroBalanceNumber}>
              {balanceHidden ? '•••••' : coinsBalance.toLocaleString()}
            </Text>
            <Ionicons
              name={balanceHidden ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color={colors.textMuted}
              style={{ marginLeft: 8 }}
            />
          </TouchableOpacity>

          <Text style={styles.heroFiatValue}>
            {balanceHidden ? '•••••' : formattedFiatEquivalent}
          </Text>

          <TouchableOpacity
            style={styles.addCoinsBtn}
            onPress={() => {
              triggerHaptic();
              onOpenRecharge();
            }}
            activeOpacity={0.86}
          >
            <Text style={styles.addCoinsBtnText}>Add Coins</Text>
          </TouchableOpacity>
        </View>

        {/* 3. Slim Horizontal Quick Recharge Row (3 options) */}
        <View style={styles.quickSection}>
          <Text style={styles.sectionTitle}>Quick Recharge</Text>

          <View style={styles.quickPacksRow}>
            {COIN_PACKAGES.filter((pack) => pack.id !== 'pack_super')
              .slice(0, 3)
              .map((pack) => (
                <TouchableOpacity
                key={pack.id}
                style={styles.quickPackPill}
                onPress={() => {
                  triggerHaptic();
                  onOpenRecharge(pack);
                }}
                activeOpacity={0.75}
              >
                <View style={styles.quickPackTop}>
                  <NiaCoinIcon size={14} style={{ marginRight: 4 }} />
                  <Text
                    style={styles.quickPackCoins}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {pack.coins.toLocaleString()}
                  </Text>
                </View>
                <Text
                  style={styles.quickPackPrice}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {pack.priceTzs} TZS
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.sectionDivider} />

        {/* 4. Borderless Activity List */}
        <View style={styles.activitySection}>
          <Text style={styles.sectionTitle}>Activity</Text>

          {transactions.length > 0 && (
            <View style={styles.historyFiltersRow}>
              {(['All', 'topup', 'boost', 'verification'] as const).map((filter) => {
                const isSelected = historyFilter === filter;
                const label =
                  filter === 'topup'
                    ? 'Top-Up'
                    : filter === 'boost'
                    ? 'Boost'
                    : filter === 'verification'
                    ? 'Verification'
                    : 'All';
                return (
                  <TouchableOpacity
                    key={filter}
                    style={[
                      styles.historyFilterPill,
                      isSelected && styles.historyFilterPillSelected,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setHistoryFilter(filter);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.historyFilterText,
                        isSelected && styles.historyFilterTextSelected,
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {filteredHistory.length === 0 ? (
            <View style={styles.emptyActivityState}>
              <Ionicons
                name="receipt-outline"
                size={30}
                color={colors.textMuted}
                style={{ marginBottom: 8 }}
              />
              <Text style={styles.emptyActivityText}>No activity yet</Text>
            </View>
          ) : (
            <View>
              {filteredHistory.map((act, idx) => {
                const isPositive = act.coins_delta > 0;
                const formattedCoins = `${isPositive ? '+' : ''}${act.coins_delta.toLocaleString('en-US')}`;
                return (
                  <TouchableOpacity
                    key={act.id}
                    style={[
                      styles.historyRowItem,
                      idx < filteredHistory.length - 1 && styles.historyRowDivider,
                    ]}
                    activeOpacity={0.7}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedTx(act);
                    }}
                  >
                    <View
                      style={[
                        styles.historyIconWrap,
                        isPositive && styles.historyIconWrapPositive,
                      ]}
                    >
                      {act.type === 'verification' ? (
                        <Image
                          source={require('../../../assets/black-badge.png')}
                          style={{ width: 18, height: 18 }}
                          contentFit="contain"
                          tintColor={colors.logoTint}
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                      ) : act.type === 'topup' ||
                        act.type === 'refund' ||
                        act.type === 'bonus' ? (
                        <Ionicons name="arrow-down" size={18} color="#059669" />
                      ) : (
                        <Ionicons name="flash" size={17} color={colors.textPrimary} />
                      )}
                    </View>

                    <View style={styles.historyDetails}>
                      <Text style={styles.historyTitle} numberOfLines={1}>
                        {act.title}
                      </Text>
                      <Text style={styles.historyDate}>
                        {formatWalletTxDate(act.created_at)}
                      </Text>
                    </View>

                    <Text
                      style={[
                        styles.historyAmount,
                        isPositive && styles.historyAmountPositive,
                      ]}
                    >
                      {formattedCoins}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Minimal In-Tree Transaction Receipt Sheet */}
      {renderedTx !== null && (
        <View style={styles.receiptOverlayRoot} pointerEvents="box-none">
          <TouchableWithoutFeedback
            onPress={() => {
              triggerHaptic();
              setSelectedTx(null);
            }}
          >
            <Animated.View
              style={[
                styles.receiptBackdrop,
                { opacity: receiptBackdropAnim },
              ]}
            />
          </TouchableWithoutFeedback>

          <Animated.View
            style={[
              styles.receiptSheet,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 12,
                transform: [{ translateY: receiptSheetAnim }],
              },
            ]}
          >
            <View style={styles.receiptHandle} />

            <View style={styles.receiptTopBlock}>
              <Text style={styles.receiptTitle}>{renderedTx.title}</Text>
              <Text
                style={[
                  styles.receiptDelta,
                  renderedTx.coins_delta > 0 && styles.receiptDeltaPositive,
                ]}
              >
                {`${renderedTx.coins_delta > 0 ? '+' : ''}${renderedTx.coins_delta.toLocaleString(
                  'en-US'
                )} Coins`}
              </Text>
            </View>

            <View style={styles.receiptDetailsList}>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptRowLabel}>Type</Text>
                <Text style={styles.receiptRowValue}>
                  {getTxTypeLabel(renderedTx.type)}
                </Text>
              </View>

              <View style={styles.receiptRowDivider} />

              <View style={styles.receiptRow}>
                <Text style={styles.receiptRowLabel}>Date</Text>
                <Text style={styles.receiptRowValue}>
                  {formatWalletTxDate(renderedTx.created_at)}
                </Text>
              </View>

              {Boolean(renderedTx.amount_tzs) && (
                <>
                  <View style={styles.receiptRowDivider} />
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptRowLabel}>Amount</Text>
                    <Text style={styles.receiptRowValue}>
                      {Number(renderedTx.amount_tzs).toLocaleString('en-US')} TZS
                    </Text>
                  </View>
                </>
              )}

              <View style={styles.receiptRowDivider} />

              <View style={styles.receiptRow}>
                <Text style={styles.receiptRowLabel}>Balance After</Text>
                <Text style={styles.receiptRowValue}>
                  {Number(renderedTx.balance_after || 0).toLocaleString('en-US')} Coins
                </Text>
              </View>

              {Boolean(renderedTx.reference_id) && (
                <>
                  <View style={styles.receiptRowDivider} />
                  <TouchableOpacity
                    style={styles.receiptRow}
                    activeOpacity={0.7}
                    onPress={() =>
                      void handleCopyReference(String(renderedTx.reference_id))
                    }
                  >
                    <Text style={styles.receiptRowLabel}>Reference</Text>
                    <View style={styles.receiptCopyGroup}>
                      <Text style={styles.receiptRowValue} numberOfLines={1}>
                        {copiedRef ? 'Copied' : String(renderedTx.reference_id)}
                      </Text>
                      <Ionicons
                        name={copiedRef ? 'checkmark' : 'copy-outline'}
                        size={14}
                        color={colors.textMuted}
                      />
                    </View>
                  </TouchableOpacity>
                </>
              )}
            </View>

            <TouchableOpacity
              style={styles.receiptDoneBtn}
              activeOpacity={0.86}
              onPress={() => {
                triggerHaptic();
                setSelectedTx(null);
              }}
            >
              <Text style={styles.receiptDoneBtnText}>Done</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    walletHeaderBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
      backgroundColor: colors.bg,
    },
    walletHeaderSideSpacer: {
      width: 80,
    },
    walletHeaderBackBtn: {
      width: 80,
      height: 36,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    walletHeaderTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    currencyPillBtn: {
      minWidth: 80,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    currencyPillFlag: {
      fontSize: 14,
    },
    currencyPillText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    scrollContent: {
      paddingHorizontal: 18,
    },

    /* Open Minimalist Balance Hero */
    heroCanvasSection: {
      alignItems: 'center',
      paddingTop: 22,
      paddingBottom: 16,
    },
    heroBalanceLabel: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 8,
    },
    heroBalanceTapRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroBalanceNumber: {
      fontSize: 44,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -1.2,
      fontVariant: ['tabular-nums'],
    },
    heroFiatValue: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textMuted,
      marginTop: 4,
    },
    addCoinsBtn: {
      width: '100%',
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 22,
    },
    addCoinsBtnText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.primaryText,
    },

    sectionDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
    },

    /* Slim Horizontal Quick Recharge Strip */
    quickSection: {
      paddingTop: 6,
      paddingBottom: 20,
    },
    sectionTitle: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 14,
    },
    quickPacksRow: {
      flexDirection: 'row',
      gap: 8,
    },
    quickPackPill: {
      flex: 1,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 11,
      paddingHorizontal: 6,
      alignItems: 'center',
    },
    quickPackTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 3,
    },
    quickPackCoins: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    quickPackPrice: {
      fontSize: 10.5,
      fontWeight: '600',
      color: colors.textMuted,
    },

    /* Borderless Activity Section */
    activitySection: {
      paddingTop: 20,
    },
    historyFiltersRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 12,
    },
    historyFilterPill: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    historyFilterPillSelected: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    historyFilterText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    historyFilterTextSelected: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    emptyActivityState: {
      paddingVertical: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyActivityText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textMuted,
    },
    historyRowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 14,
    },
    historyRowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    historyIconWrap: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    historyIconWrapPositive: {
      backgroundColor: colors.successBg,
    },
    historyDetails: {
      flex: 1,
      marginRight: 10,
    },
    historyTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    historyDate: {
      fontSize: 12,
      color: colors.textMuted,
    },
    historyAmount: {
      fontSize: 14.5,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    historyAmountPositive: {
      color: colors.success,
    },

    /* Minimal In-Tree Receipt Sheet */
    receiptOverlayRoot: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 60,
      elevation: 60,
      justifyContent: 'flex-end',
    },
    receiptBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.backdrop,
    },
    receiptSheet: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: 10,
      paddingHorizontal: 20,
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
          elevation: 16,
        },
      }),
    },
    receiptHandle: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 16,
    },
    receiptTopBlock: {
      alignItems: 'center',
      marginBottom: 18,
    },
    receiptTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textSecondary,
      marginBottom: 4,
      textAlign: 'center',
    },
    receiptDelta: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.6,
    },
    receiptDeltaPositive: {
      color: colors.success,
    },
    receiptDetailsList: {
      marginBottom: 20,
    },
    receiptRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
    },
    receiptRowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
    },
    receiptRowLabel: {
      fontSize: 13.5,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    receiptRowValue: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
      maxWidth: '65%',
      textAlign: 'right',
    },
    receiptCopyGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: '65%',
    },
    receiptDoneBtn: {
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    receiptDoneBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.primaryText,
    },
  });
