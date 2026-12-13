import React, { useState, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  WalletCurrency,
  SUPPORTED_WALLET_CURRENCIES,
  CurrencyConfig,
  COIN_EXCHANGE_CONFIG,
} from '../../types/marketplace';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

interface WalletSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  walletCurrency: WalletCurrency;
  onSelectCurrency: (currency: WalletCurrency) => void;
}

export const WalletSettingsModal: React.FC<WalletSettingsModalProps> = ({
  visible,
  onClose,
  walletCurrency,
  onSelectCurrency,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [walletSettingsSubView, setWalletSettingsSubView] = useState<'main' | 'rates' | 'currency' | 'help'>('main');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const activeCurrencyConfig: CurrencyConfig =
    SUPPORTED_WALLET_CURRENCIES.find((c) => c.code === walletCurrency) ||
    SUPPORTED_WALLET_CURRENCIES[0];

  const isRatesView = walletSettingsSubView === 'rates';
  const isCurrencyView = walletSettingsSubView === 'currency';
  const isHelpView = walletSettingsSubView === 'help';

  const ratePerCoin = COIN_EXCHANGE_CONFIG.RATE_PER_COIN[walletCurrency] ?? COIN_EXCHANGE_CONFIG.TZS_PER_COIN;

  const formatConverted = (coins: number) => {
    const val = coins * ratePerCoin;
    if (walletCurrency === 'USD') {
      return `$${val.toFixed(2)}`;
    }
    const formatted = val < 10 ? val.toFixed(1).replace(/\.0$/, '') : Math.round(val).toLocaleString('en-US');
    return `${formatted} ${walletCurrency}`;
  };

  const singleCoinFormatted =
    walletCurrency === 'USD'
      ? `$${ratePerCoin.toFixed(3)}`
      : `${ratePerCoin} ${walletCurrency}`;

  const handleBack = () => {
    triggerHaptic();
    if (walletSettingsSubView !== 'main') {
      setWalletSettingsSubView('main');
    } else {
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleBack}
    >
      <View style={styles.container}>
        <StatusBar style={colors.statusBar} />
        {/* Fixed Header */}
        <View
          style={[
            styles.header,
            { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16) },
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
          <Text style={styles.headerTitle}>
            {isRatesView
              ? 'Coin Rates'
              : isCurrencyView
              ? 'Choose your currency'
              : isHelpView
              ? 'Help'
              : 'Wallet Settings'}
          </Text>
          <View style={{ width: 40 }} />
        </View>

        {isRatesView ? (
          /* Dedicated Full Page: Coin Rates & Minimum Recharge */
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Standard Exchange Rate Card */}
            <Text style={styles.sectionLabel}>Exchange Rate</Text>
            <View style={styles.rateHeroCard}>
              <View style={styles.rateHeroTopRow}>
                <View style={styles.rateHeroBadge}>
                  <Ionicons name="swap-horizontal" size={14} color="#0F172A" />
                  <Text style={styles.rateHeroBadgeText}>OFFICIAL RATE</Text>
                </View>
                <Text style={styles.rateCurrencyTag}>
                  {activeCurrencyConfig.flag} {walletCurrency}
                </Text>
              </View>

              <Text style={styles.rateHeroValue}>1 NIA Coin = {singleCoinFormatted}</Text>
              <Text style={styles.rateHeroSub}>
                100 NIA Coins = {formatConverted(100)} · Fixed store credit rate with zero hidden conversion fees.
              </Text>
            </View>

            {/* 2. Minimum Acceptable Recharge Card */}
            <Text style={styles.sectionLabel}>Recharge Limit</Text>
            <View style={styles.rateInfoCard}>
              <View style={styles.rateInfoRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="shield-checkmark-outline" size={20} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rateInfoTitle}>Minimum Acceptable Recharge</Text>
                  <Text style={styles.rateInfoHighlight}>
                    {COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS.toLocaleString('en-US')} Coins ({formatConverted(COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS)})
                  </Text>
                </View>
              </View>
              <Text style={styles.rateInfoBody}>
                Covers mobile money processing across M-Pesa, Yas, Airtel Money & Halopesa and gives you enough balance to start boosting posts immediately.
              </Text>
            </View>

            {/* 3. Utility Pricing Guide (Boost & Verification) */}
            <Text style={styles.sectionLabel}>What Your Coins Unlock</Text>
            <View style={styles.utilityListCard}>
              <View style={styles.utilityRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="flash-outline" size={19} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.utilityTitle}>24-Hour Post Boost</Text>
                  <Text style={styles.utilitySub}>Priority feed & search visibility for 1 day</Text>
                </View>
                <View style={styles.utilityPriceCol}>
                  <Text style={styles.utilityCoins}>{COIN_EXCHANGE_CONFIG.BOOST_24H_COINS} Coins</Text>
                  <Text style={styles.utilityFiat}>{formatConverted(COIN_EXCHANGE_CONFIG.BOOST_24H_COINS)}</Text>
                </View>
              </View>

              <View style={styles.utilityDivider} />

              <View style={styles.utilityRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="rocket-outline" size={19} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.utilityTitle}>7-Day Post Boost</Text>
                  <Text style={styles.utilitySub}>Maximum reach across buyers for 1 full week</Text>
                </View>
                <View style={styles.utilityPriceCol}>
                  <Text style={styles.utilityCoins}>{COIN_EXCHANGE_CONFIG.BOOST_7D_COINS.toLocaleString('en-US')} Coins</Text>
                  <Text style={styles.utilityFiat}>{formatConverted(COIN_EXCHANGE_CONFIG.BOOST_7D_COINS)}</Text>
                </View>
              </View>

              <View style={styles.utilityDivider} />

              <View style={styles.utilityRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="checkmark-circle-outline" size={19} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.utilityTitle}>Verified Merchant Badge</Text>
                  <Text style={styles.utilitySub}>Official trusted seller badge on profile & feed</Text>
                </View>
                <View style={styles.utilityPriceCol}>
                  <Text style={styles.utilityCoins}>{COIN_EXCHANGE_CONFIG.VERIFICATION_COINS.toLocaleString('en-US')} Coins</Text>
                  <Text style={styles.utilityFiat}>{formatConverted(COIN_EXCHANGE_CONFIG.VERIFICATION_COINS)}</Text>
                </View>
              </View>
            </View>
          </ScrollView>
        ) : isCurrencyView ? (
          /* Dedicated Full Page: Choose your currency */
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sectionLabel}>Select Currency</Text>
            <View style={styles.currencySelectList}>
              {SUPPORTED_WALLET_CURRENCIES.map((item) => {
                const isSelected = walletCurrency === item.code;
                return (
                  <TouchableOpacity
                    key={item.code}
                    style={[
                      styles.currencySelectCard,
                      isSelected && styles.currencySelectCardSelected,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      onSelectCurrency(item.code);
                      setTimeout(() => {
                        setWalletSettingsSubView('main');
                      }, 120);
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.currencyFlagCircle}>
                      <Text style={styles.currencyFlagText}>{item.flag}</Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.currencySelectName,
                          isSelected && styles.currencySelectNameSelected,
                        ]}
                      >
                        {item.name}
                      </Text>
                      <Text style={styles.currencySelectCountry}>
                        {item.country} • {item.code} ({item.symbol})
                      </Text>
                    </View>

                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
                    ) : (
                      <View style={styles.currencyRadioUnselected} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        ) : isHelpView ? (
          /* Dedicated Full Page: Help */
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sectionLabel}>Frequent Questions</Text>
            <View style={{ gap: 10 }}>
              {[
                {
                  id: 'faq_coins',
                  icon: 'help-buoy-outline',
                  q: 'What are Nia Coins?',
                  a: 'Nia Coins are your pre-funded store credits used to boost listings, gain priority search placement, and unlock verified store badges.',
                },
                {
                  id: 'faq_recharge',
                  icon: 'phone-portrait-outline',
                  q: 'How do I recharge?',
                  a: 'Choose any package under Recharge and complete the mobile payment using M-Pesa, Tigo Pesa, Airtel Money, or Halopesa. Your coins are credited instantly upon USSD confirmation.',
                },
                {
                  id: 'faq_refund',
                  icon: 'shield-checkmark-outline',
                  q: 'Refund policy & validity',
                  a: 'All coin recharges are non-refundable store credits. Your coins never expire, and your balance stays securely in your wallet ready for your next promotion.',
                },
                {
                  id: 'faq_support',
                  icon: 'chatbubbles-outline',
                  q: 'Need 24/7 Support?',
                  a: 'If you have any questions regarding payments or balance discrepancy, our seller support desk is available to assist you via WhatsApp or in-app support.',
                },
              ].map((faq) => {
                const isExpanded = expandedFaqId === faq.id;
                return (
                  <TouchableOpacity
                    key={faq.id}
                    style={styles.faqCard}
                    onPress={() => {
                      triggerHaptic();
                      setExpandedFaqId(isExpanded ? null : faq.id);
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.faqHeaderRow}>
                      <Ionicons
                        name={faq.icon as any}
                        size={18}
                        color={colors.textPrimary}
                        style={{ marginRight: 10 }}
                      />
                      <Text style={styles.faqQuestionText}>{faq.q}</Text>
                      <Ionicons
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={colors.textPrimary}
                      />
                    </View>
                    {isExpanded && (
                      <Text style={styles.faqAnswerText}>{faq.a}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        ) : (
          /* Main Wallet Settings Page */
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Section 1 (Top): Coin Rates */}
            <Text style={styles.sectionLabel}>Coin Rates</Text>
            <TouchableOpacity
              style={styles.card}
              onPress={() => {
                triggerHaptic();
                setWalletSettingsSubView('rates');
              }}
              activeOpacity={0.7}
            >
              <View style={styles.cardRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="swap-horizontal-outline" size={20} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Coin Rates</Text>
                  <Text style={styles.cardSubtitle}>
                    1 Coin = {singleCoinFormatted} · Min. {formatConverted(COIN_EXCHANGE_CONFIG.MIN_RECHARGE_COINS)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </View>
            </TouchableOpacity>

            {/* Section 2: Independent Currency Card */}
            <Text style={styles.sectionLabel}>Currency</Text>
            <TouchableOpacity
              style={styles.card}
              onPress={() => {
                triggerHaptic();
                setWalletSettingsSubView('currency');
              }}
              activeOpacity={0.7}
            >
              <View style={styles.cardRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="cash-outline" size={20} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Currency</Text>
                  <Text style={styles.cardSubtitle}>
                    {activeCurrencyConfig.name} ({activeCurrencyConfig.symbol})
                  </Text>
                </View>
                <View style={styles.valuePill}>
                  <Text style={styles.valuePillFlag}>{activeCurrencyConfig.flag}</Text>
                  <Text style={styles.valuePillText}>{walletCurrency}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </View>
            </TouchableOpacity>

            {/* Section 2: Independent Help Card */}
            <Text style={styles.sectionLabel}>Help & Guide</Text>
            <TouchableOpacity
              style={styles.card}
              onPress={() => {
                triggerHaptic();
                setWalletSettingsSubView('help');
              }}
              activeOpacity={0.7}
            >
              <View style={styles.cardRow}>
                <View style={styles.iconWrap}>
                  <Ionicons name="help-circle-outline" size={20} color={colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Help</Text>
                  <Text style={styles.cardSubtitle}>FAQ, coin guides & seller support</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </View>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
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
    color: colors.textPrimary,
    textAlign: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 48,
  },
  rateHeroCard: {
    backgroundColor: colors.heroCardBg,
    borderRadius: 18,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rateHeroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  rateHeroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 5,
  },
  rateHeroBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 0.5,
  },
  rateCurrencyTag: {
    fontSize: 12.5,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.85)',
  },
  rateHeroValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.heroCardText,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  rateHeroSub: {
    fontSize: 12.5,
    color: colors.heroCardSubText,
    lineHeight: 18,
  },
  rateInfoCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 15,
    marginBottom: 20,
  },
  rateInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  rateInfoTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  rateInfoHighlight: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  rateInfoBody: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  utilityListCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 20,
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  utilityDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  utilityTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  utilitySub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  utilityPriceCol: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  utilityCoins: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  utilityFiat: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 1,
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  card: {
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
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
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  valuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  valuePillFlag: {
    fontSize: 14,
    marginRight: 5,
  },
  valuePillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  currencySelectList: {
    gap: 8,
  },
  currencySelectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  currencySelectCardSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  currencyFlagCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  currencyFlagText: {
    fontSize: 22,
  },
  currencySelectName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  currencySelectNameSelected: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  currencySelectCountry: {
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  currencyRadioUnselected: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  faqCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  faqHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  faqQuestionText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  faqAnswerText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
});
