import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  COIN_PACKAGES,
  COIN_EXCHANGE_CONFIG,
  CoinPackage,
  WalletCurrency,
} from '../../../types/marketplace';
import { WalletTransaction, formatWalletTxDate } from '../../../lib/commerce/walletService';
import { WalletSkeleton } from '../../skeletons/WalletSkeleton';
import { useTheme, ThemeColors } from '../../../lib/core/themeContext';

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
  onBack?: () => void;
  onScroll?: (e: any) => void;
}

export const WalletTab: React.FC<WalletTabProps> = ({
  coinsBalance,
  transactions = [],
  walletCurrency = 'TZS',
  loading = false,
  onOpenRecharge,
  onOpenSettings,
  onBack,
  onScroll,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [historyFilter, setHistoryFilter] = useState<'All' | 'topup' | 'boost' | 'verification'>('All');

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const ratePerCoin = COIN_EXCHANGE_CONFIG.RATE_PER_COIN[walletCurrency] ?? COIN_EXCHANGE_CONFIG.TZS_PER_COIN;
  const fiatValue = coinsBalance * ratePerCoin;
  const formattedFiatEquivalent =
    walletCurrency === 'USD'
      ? `≈ $${fiatValue.toFixed(2)}`
      : `≈ ${Math.round(fiatValue).toLocaleString('en-US')} ${walletCurrency}`;
  const singleRateText =
    walletCurrency === 'USD'
      ? `1 Coin = $${ratePerCoin.toFixed(3)}`
      : `1 Coin = ${ratePerCoin} ${walletCurrency}`;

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
      {/* 1. Header Bar: Back (when opened from Tools) + Centered "Wallet" Title + Settings Gear Icon */}
      <View style={styles.walletHeaderBar}>
        {onBack ? (
          <TouchableOpacity
            style={styles.walletHeaderGearBtn}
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
          style={styles.walletHeaderGearBtn}
          onPress={() => {
            triggerHaptic();
            onOpenSettings();
          }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          activeOpacity={0.7}
        >
          <Ionicons name="settings-outline" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: 4, paddingBottom: 110 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {/* 2. Signature Obsidian Balance Hero Card */}
        <View style={styles.walletHeroCard}>
          <View style={styles.walletHeroTopRow}>
            <Text style={styles.walletHeroLabel}>AVAILABLE BALANCE</Text>
            <TouchableOpacity
              style={styles.walletHeroRatePill}
              onPress={() => {
                triggerHaptic();
                onOpenSettings();
              }}
              activeOpacity={0.75}
            >
              <Text style={styles.walletHeroRateText}>{singleRateText}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.walletBalanceRow}>
            <NiaCoinIcon size={34} style={{ marginRight: 10 }} />
            <Text style={styles.walletBalanceValue}>{coinsBalance.toLocaleString()}</Text>
          </View>

          <Text style={styles.walletHeroFiatText}>{formattedFiatEquivalent}</Text>

          <View style={styles.walletHeroActionsRow}>
            <TouchableOpacity
              style={styles.walletHeroPrimaryBtn}
              onPress={() => {
                triggerHaptic();
                onOpenRecharge();
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={18} color="#0F172A" style={{ marginRight: 5 }} />
              <Text style={styles.walletHeroPrimaryBtnText}>Recharge Coins</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.walletHeroSecondaryBtn}
              onPress={() => {
                triggerHaptic();
                onOpenSettings();
              }}
              activeOpacity={0.8}
            >
              <Ionicons name="swap-horizontal-outline" size={16} color="#FFFFFF" style={{ marginRight: 5 }} />
              <Text style={styles.walletHeroSecondaryBtnText}>Rates</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. Quick Recharge (2x2 Grid with Popular highlight & pre-selected pack) */}
        <View style={styles.coinsSectionHeaderRow}>
          <Text style={styles.coinsSectionTitle}>Quick Recharge</Text>
          <Text style={styles.coinsSectionMeta}>Min. {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS} Coins</Text>
        </View>

        <View style={styles.coinsPacksGrid}>
          {COIN_PACKAGES.map((pack) => {
            const isPopular = pack.id === 'pack_growth';
            return (
              <TouchableOpacity
                key={pack.id}
                style={[styles.coinPackCard, isPopular && styles.coinPackCardPopular]}
                onPress={() => {
                  triggerHaptic();
                  onOpenRecharge(pack);
                }}
                activeOpacity={0.78}
              >
                {isPopular && (
                  <View style={styles.coinPackPopularBadge}>
                    <Text style={styles.coinPackPopularBadgeText}>POPULAR</Text>
                  </View>
                )}
                <View style={styles.coinPackTopRow}>
                  <NiaCoinIcon size={18} style={{ marginRight: 6 }} />
                  <Text style={styles.coinPackAmountText} numberOfLines={1} adjustsFontSizeToFit>
                    {pack.coins.toLocaleString()}
                  </Text>
                </View>

                <Text style={styles.coinPackPriceText} numberOfLines={1} adjustsFontSizeToFit>
                  {pack.priceTzs} TZS
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 4. History */}
        <View style={styles.coinsSectionHeaderRow}>
          <Text style={styles.coinsSectionTitle}>History</Text>
        </View>

        {/* Filters: All, topup, boost, verification */}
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
                activeOpacity={0.7}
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

        {/* Clean Grouped History List with Hairline Dividers & Color-Coded Amounts */}
        <View style={styles.historyGroupedCard}>
          {filteredHistory.length === 0 ? (
            <View style={{ paddingVertical: 32, paddingHorizontal: 20, alignItems: 'center' }}>
              <Ionicons name="receipt-outline" size={32} color={colors.textMuted} style={{ marginBottom: 8 }} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 }}>
                No wallet activity yet
              </Text>
              <Text style={{ fontSize: 12.5, color: colors.textSecondary, textAlign: 'center', lineHeight: 18 }}>
                {historyFilter === 'All'
                  ? 'Your mobile money top-ups, post boosts, and verification receipts will appear here.'
                  : `No ${historyFilter} transactions recorded yet.`}
              </Text>
            </View>
          ) : (
            filteredHistory.map((act, idx) => {
              const isPositive = act.coins_delta > 0;
              const formattedCoins = `${isPositive ? '+' : ''}${act.coins_delta.toLocaleString('en-US')}`;
              return (
                <View
                  key={act.id}
                  style={[
                    styles.historyRowItem,
                    idx < filteredHistory.length - 1 && styles.historyRowDivider,
                  ]}
                >
                  <View style={[styles.historyIconWrap, isPositive && styles.historyIconWrapPositive]}>
                    {act.type === 'verification' ? (
                      <Image
                        source={require('../../../assets/black-badge.png')}
                        style={{ width: 19, height: 19 }}
                        contentFit="contain"
                        tintColor={colors.logoTint}
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : act.type === 'topup' || act.type === 'refund' || act.type === 'bonus' ? (
                      <Ionicons name="arrow-down" size={18} color="#059669" />
                    ) : (
                      <Ionicons name="flash" size={17} color={colors.textPrimary} />
                    )}
                  </View>

                  <View style={styles.historyDetails}>
                    <Text style={styles.historyTitle}>{act.title}</Text>
                    <Text style={styles.historyDate}>{formatWalletTxDate(act.created_at)}</Text>
                  </View>

                  <Text style={[styles.historyAmount, isPositive && styles.historyAmountPositive]}>
                    {formattedCoins}
                  </Text>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  walletHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.bg,
  },
  walletHeaderSideSpacer: {
    width: 36,
  },
  walletHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  walletHeaderGearBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  walletHeroCard: {
    backgroundColor: colors.heroCardBg,
    borderRadius: 22,
    padding: 20,
    marginTop: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  walletHeroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  walletHeroLabel: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.65)',
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  walletHeroRatePill: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  walletHeroRateText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.9)',
  },
  walletBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  walletBalanceValue: {
    fontSize: 36,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.8,
  },
  walletHeroFiatText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.68)',
    marginBottom: 18,
  },
  walletHeroActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  walletHeroPrimaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletHeroPrimaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  walletHeroSecondaryBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.14)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletHeroSecondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  coinsSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 12,
  },
  coinsSectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  coinsSectionMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  coinsPacksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 8,
  },
  coinPackCard: {
    width: '48.4%',
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    position: 'relative',
  },
  coinPackCardPopular: {
    borderColor: colors.outlineStroke,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  coinPackPopularBadge: {
    position: 'absolute',
    top: -9,
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  coinPackPopularBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.primaryText,
    letterSpacing: 0.6,
  },
  coinPackTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  coinPackAmountText: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  coinPackPriceText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  historyFiltersRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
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
  historyGroupedCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    marginBottom: 20,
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
  },
  historyTitle: {
    fontSize: 14,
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
  },
  historyAmountPositive: {
    color: colors.success,
  },
});
