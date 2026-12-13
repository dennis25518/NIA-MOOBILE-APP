import React, { useState, useEffect, useMemo, useRef } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../lib/core/supabase';
import { COIN_EXCHANGE_CONFIG, SupabaseLocationItem, WalletCurrency } from '../../types/marketplace';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { CoinRechargeModal } from '../wallet/CoinRechargeModal';

const NIA_COIN_SVG = require('../../assets/coin.svg');

export type BoostGoalId = 'orders' | 'profile' | 'local';
export type BoostAudienceId = 'verified_hubs' | 'nationwide';

export interface BoostPlan {
  id: '24h' | '3d' | '7d';
  title: string;
  subtitle: string;
  durationDays: number;
  coins: number;
  priceTzs: number;
  reachHubs: string;
  reachNationwide: string;
  multiplier: string;
  popular?: boolean;
  goal?: BoostGoalId;
  audience?: BoostAudienceId;
  targetHubs?: string[];
}

const BOOST_GOALS: Array<{
  id: BoostGoalId;
  label: string;
  desc: string;
  icon: any;
  recommended?: boolean;
}> = [
  {
    id: 'orders',
    label: 'More Orders & Calls',
    desc: 'Prioritize high-intent buyers & top ChatGPT search matching',
    icon: 'bag-handle-outline',
    recommended: true,
  },
  {
    id: 'profile',
    label: 'More Profile Visits',
    desc: 'Grow your followers & drive buyers to browse your full shop',
    icon: 'person-add-outline',
  },
  {
    id: 'local',
    label: 'Local Area Push',
    desc: 'Maximize visibility among nearby shoppers ready for pickup',
    icon: 'location-outline',
  },
];

const BOOST_PLANS: BoostPlan[] = [
  {
    id: '24h',
    title: '24 Hours',
    subtitle: 'Quick visibility spike for 1 day',
    durationDays: 1,
    coins: COIN_EXCHANGE_CONFIG.BOOST_24H_COINS,
    priceTzs: COIN_EXCHANGE_CONFIG.BOOST_24H_COINS * COIN_EXCHANGE_CONFIG.TZS_PER_COIN,
    reachHubs: '400 – 900',
    reachNationwide: '650 – 1,400',
    multiplier: '~3× reach',
  },
  {
    id: '3d',
    title: '3 Days',
    subtitle: 'Steady weekend or flash-sale push',
    durationDays: 3,
    coins: COIN_EXCHANGE_CONFIG.BOOST_3D_COINS,
    priceTzs: COIN_EXCHANGE_CONFIG.BOOST_3D_COINS * COIN_EXCHANGE_CONFIG.TZS_PER_COIN,
    reachHubs: '1,200 – 2,600',
    reachNationwide: '2,000 – 4,200',
    multiplier: '~6× reach',
  },
  {
    id: '7d',
    title: '7 Days',
    subtitle: 'Maximum feed & AI priority for 1 full week',
    durationDays: 7,
    coins: COIN_EXCHANGE_CONFIG.BOOST_7D_COINS,
    priceTzs: COIN_EXCHANGE_CONFIG.BOOST_7D_COINS * COIN_EXCHANGE_CONFIG.TZS_PER_COIN,
    reachHubs: '3,000 – 6,500',
    reachNationwide: '5,000 – 11,000',
    multiplier: '~10× reach',
    popular: true,
  },
];

interface BoostListingModalProps {
  visible: boolean;
  listing: any | null;
  sellerId?: string;
  coinsBalance: number;
  walletCurrency?: WalletCurrency;
  isBoosting: boolean;
  onClose: () => void;
  onConfirmBoost: (plan: BoostPlan) => Promise<boolean> | void;
  onOpenRecharge?: () => void;
  onRefreshWallet?: () => Promise<void> | void;
  formatTzs?: (val: number | string | undefined | null) => string;
  inline?: boolean;
}

const formatHubLabel = (loc: SupabaseLocationItem) => {
  if (loc.district && loc.name.toLowerCase() !== loc.district.toLowerCase()) {
    return `${loc.name}, ${loc.district}`;
  }
  return loc.name;
};

export const BoostListingModal: React.FC<BoostListingModalProps> = ({
  visible,
  listing,
  sellerId,
  coinsBalance,
  walletCurrency = 'TZS',
  isBoosting,
  onClose,
  onConfirmBoost,
  onOpenRecharge,
  onRefreshWallet,
  formatTzs = (val) => `${Number(val || 0).toLocaleString()} TZS`,
  inline = false,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const searchTimerRef = useRef<any>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedGoal, setSelectedGoal] = useState<BoostGoalId>('orders');
  const [selectedAudience, setSelectedAudience] = useState<BoostAudienceId>('verified_hubs');
  const [selectedHubs, setSelectedHubs] = useState<string[]>([]);
  const [hubSearch, setHubSearch] = useState('');
  const [dbLocations, setDbLocations] = useState<SupabaseLocationItem[]>([]);
  const [isLoadingHubs, setIsLoadingHubs] = useState(false);

  const [selectedPlan, setSelectedPlan] = useState<BoostPlan>(BOOST_PLANS[2]);
  const [boostActivated, setBoostActivated] = useState(false);
  const [showInlineRecharge, setShowInlineRecharge] = useState(false);

  const formatPlanFiat = (coins: number) => {
    const rate = COIN_EXCHANGE_CONFIG.RATE_PER_COIN[walletCurrency] ?? COIN_EXCHANGE_CONFIG.TZS_PER_COIN;
    const val = coins * rate;
    return walletCurrency === 'USD'
      ? `$${val.toFixed(2)}`
      : `${Math.round(val).toLocaleString('en-US')} ${walletCurrency}`;
  };

  const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const fetchDefaultHubs = async () => {
    setIsLoadingHubs(true);
    try {
      const { data, error } = await supabase
        .from('locations')
        .select('id, name, ward, district, region, is_popular_hub')
        .eq('is_active', true)
        .order('is_popular_hub', { ascending: false })
        .limit(25);

      if (!error && data) {
        setDbLocations(data);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingHubs(false);
    }
  };

  useEffect(() => {
    if (visible) {
      setStep(1);
      setBoostActivated(false);
      setShowInlineRecharge(false);
      setSelectedGoal('orders');
      setSelectedAudience('verified_hubs');
      setHubSearch('');

      const defaultCity = String(listing?.location || listing?.sellers?.location || '')
        .split(',')
        .slice(0, 2)
        .map((p) => p.trim())
        .filter(Boolean)
        .join(', ');
      setSelectedHubs(defaultCity ? [defaultCity] : []);

      if (coinsBalance >= BOOST_PLANS[2].coins) {
        setSelectedPlan(BOOST_PLANS[2]);
      } else if (coinsBalance >= BOOST_PLANS[1].coins) {
        setSelectedPlan(BOOST_PLANS[1]);
      } else if (coinsBalance >= BOOST_PLANS[0].coins) {
        setSelectedPlan(BOOST_PLANS[0]);
      } else {
        setSelectedPlan(BOOST_PLANS[2]);
      }
    }
  }, [visible, listing?.id]);

  useEffect(() => {
    if (visible && step === 2 && dbLocations.length === 0) {
      fetchDefaultHubs();
    }
  }, [visible, step]);

  const handleHubSearchChange = (text: string) => {
    setHubSearch(text);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

    const trimmed = text.trim();
    if (!trimmed) {
      fetchDefaultHubs();
      return;
    }

    setIsLoadingHubs(true);
    searchTimerRef.current = setTimeout(async () => {
      try {
        const clean = trimmed.replace(/[%_,]/g, ' ').trim();
        const { data, error } = await supabase
          .from('locations')
          .select('id, name, ward, district, region, is_popular_hub')
          .eq('is_active', true)
          .or(
            `name.ilike.%${clean}%,ward.ilike.%${clean}%,district.ilike.%${clean}%,region.ilike.%${clean}%`
          )
          .limit(30);

        if (!error && data) {
          setDbLocations(data);
        } else {
          setDbLocations([]);
        }
      } catch {
        setDbLocations([]);
      } finally {
        setIsLoadingHubs(false);
      }
    }, 250);
  };

  const handleToggleHub = (hubLabel: string) => {
    triggerHaptic();
    setSelectedHubs((prev) => {
      if (prev.includes(hubLabel)) {
        return prev.filter((h) => h !== hubLabel);
      }
      if (prev.length >= 5) {
        return prev; // Max 5 hubs
      }
      return [...prev, hubLabel];
    });
  };

  const activeBoostRemainingText = useMemo(() => {
    if (!listing?.is_boosted || !listing?.boost_expires_at) return null;
    const msLeft = new Date(listing.boost_expires_at).getTime() - Date.now();
    if (msLeft <= 0) return null;
    const hours = Math.ceil(msLeft / (1000 * 60 * 60));
    if (hours < 24) return `${hours}h remaining`;
    return `${Math.ceil(hours / 24)}d remaining`;
  }, [listing]);

  if (!visible || !listing) return null;

  const hasEnoughCoins = coinsBalance >= selectedPlan.coins;
  const deficitCoins = Math.max(0, selectedPlan.coins - coinsBalance);
  const thumbUri =
    Array.isArray(listing.images) && listing.images[0]
      ? listing.images[0]
      : listing.image_url;

  const estimatedReachRange =
    selectedAudience === 'nationwide'
      ? selectedPlan.reachNationwide
      : selectedPlan.reachHubs;

  const selectedGoalObj = BOOST_GOALS.find((g) => g.id === selectedGoal) || BOOST_GOALS[0];
  const targetSummaryText =
    selectedAudience === 'nationwide'
      ? 'All Tanzania'
      : selectedHubs.length > 0
      ? selectedHubs.slice(0, 2).join(', ') + (selectedHubs.length > 2 ? ` +${selectedHubs.length - 2}` : '')
      : 'Selected Hubs';

  const canProceedStep2 = selectedAudience === 'nationwide' || selectedHubs.length > 0;

  const handleBack = () => {
    triggerHaptic();
    if (showInlineRecharge) {
      setShowInlineRecharge(false);
    } else if (boostActivated) {
      onClose();
    } else if (step === 3) {
      setStep(2);
    } else if (step === 2) {
      setStep(1);
    } else {
      onClose();
    }
  };

  const handleActionPress = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    if (!hasEnoughCoins) {
      // Layer Recharge directly ON TOP of Boost Step 3 (never cut off Boost or Post Page)
      setShowInlineRecharge(true);
      return;
    }
    const ok = await onConfirmBoost({
      ...selectedPlan,
      goal: selectedGoal,
      audience: selectedAudience,
      targetHubs: selectedAudience === 'nationwide' ? ['All Tanzania'] : selectedHubs,
    });
    if (ok !== false) {
      setBoostActivated(true);
    }
  };

  const headerTitle = boostActivated
    ? 'Boost Active'
    : step === 1
    ? 'Boost Goal'
    : step === 2
    ? 'Target Location'
    : 'Duration';

  const studioBody = (
    <View style={styles.root}>
      <StatusBar style={colors.statusBar} />
      {/* Fixed Header + Step Counter */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16) },
        ]}
      >
        <TouchableOpacity
          style={styles.headerBackBtn}
          onPress={handleBack}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{headerTitle}</Text>
        {!boostActivated ? (
          <View style={styles.stepPill}>
            <Text style={styles.stepPillText}>{step} / 3</Text>
          </View>
        ) : (
          <View style={{ width: 40 }} />
        )}
      </View>

      {/* 3-Step Slim Progress Bar */}
      {!boostActivated && (
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: step === 1 ? '33.3%' : step === 2 ? '66.6%' : '100%' },
            ]}
          />
        </View>
      )}

      {boostActivated ? (
        <View style={styles.successRoot}>
          <View style={styles.successCenter}>
            <View style={styles.successHalo}>
              <Ionicons name="flash" size={44} color="#059669" />
            </View>
            <Text style={styles.successTitle}>Boost Activated!</Text>
            <Text style={styles.successSub}>
              "{listing.title}" is now reaching {estimatedReachRange} buyers for{' '}
              {selectedPlan.title.toLowerCase()}.
            </Text>

            <View style={styles.successReceiptCard}>
              <Text style={styles.successReceiptLabel}>REMAINING BALANCE</Text>
              <View style={styles.successBalanceRow}>
                <Image
                  source={NIA_COIN_SVG}
                  style={{ width: 26, height: 26, marginRight: 8 }}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  transition={0}
                />
                <Text style={styles.successBalanceVal}>
                  {coinsBalance.toLocaleString('en-US')}
                </Text>
              </View>

              <View style={styles.successDivider} />

              <View style={styles.successMetaRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.successMetaLabel}>Target</Text>
                  <Text style={styles.successMetaVal} numberOfLines={1}>
                    {targetSummaryText}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.successMetaLabel}>Spent</Text>
                  <Text style={styles.successMetaVal}>
                    {selectedPlan.coins.toLocaleString('en-US')} Coins
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                triggerHaptic();
                onClose();
              }}
              activeOpacity={0.88}
            >
              <Text style={styles.primaryBtnText}>Back to Listing</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* ==================== STEP 1: SELECT GOAL ==================== */}
            {step === 1 && (
              <>
                {activeBoostRemainingText && (
                  <View style={styles.activeBoostBanner}>
                    <Ionicons name="flash" size={16} color="#059669" style={{ marginRight: 7 }} />
                    <Text style={styles.activeBoostBannerText}>
                      Currently Boosted · <Text style={{ fontWeight: '800' }}>{activeBoostRemainingText}</Text>. Completing this flow extends your boost.
                    </Text>
                  </View>
                )}

                {/* Centered Hero Product Preview: Bigger Image on Top + Title & Price Rows Below */}
                <View style={styles.productHeroBlock}>
                  {thumbUri ? (
                    <Image
                      source={{ uri: thumbUri }}
                      style={styles.productHeroImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={styles.productHeroFallback}>
                      <Ionicons name="image-outline" size={34} color="#94A3B8" />
                    </View>
                  )}
                  <Text style={styles.productHeroTitle} numberOfLines={1}>
                    {listing.title || 'Product Listing'}
                  </Text>
                  <Text style={styles.productHeroPrice}>
                    {formatTzs(listing.price_tzs || listing.price)}
                  </Text>
                </View>

                <View style={styles.step1GoalsSection}>
                  <Text style={styles.stepHeadlineCentered}>What result do you want?</Text>
                  <Text style={styles.stepSubheadlineCentered}>
                    NIA automatically optimizes feed placement and AI matching around your goal.
                  </Text>

                  <View style={styles.goalsList}>
                    {BOOST_GOALS.map((g) => {
                      const isSel = selectedGoal === g.id;
                      return (
                        <TouchableOpacity
                          key={g.id}
                          style={[styles.goalRow, isSel && styles.goalRowSelected]}
                          onPress={() => {
                            triggerHaptic();
                            setSelectedGoal(g.id);
                          }}
                          activeOpacity={0.82}
                        >
                          <View style={[styles.goalIconWrap, isSel && styles.goalIconWrapSelected]}>
                            <Ionicons name={g.icon} size={20} color={isSel ? colors.primaryText : colors.textPrimary} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={styles.goalTitle}>{g.label}</Text>
                              {g.recommended && (
                                <View style={styles.recTag}>
                                  <Text style={styles.recTagText}>RECOMMENDED</Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.goalDesc}>{g.desc}</Text>
                          </View>
                          <View style={[styles.planRadio, isSel && styles.planRadioSelected]}>
                            {isSel && <View style={styles.planRadioDot} />}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </>
            )}

            {/* ==================== STEP 2: VERIFIED HUBS TARGETING ==================== */}
            {step === 2 && (
              <>
                <Text style={styles.stepHeadline}>Where should buyers see this?</Text>
                <Text style={styles.stepSubheadline}>
                  Target specific NIA verified commercial hubs or promote nationwide.
                </Text>

                <View style={styles.audienceRow}>
                  <TouchableOpacity
                    style={[
                      styles.audiencePill,
                      selectedAudience === 'verified_hubs' && styles.audiencePillActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedAudience('verified_hubs');
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="location-outline"
                      size={16}
                      color={selectedAudience === 'verified_hubs' ? colors.primaryText : colors.textSecondary}
                      style={{ marginRight: 6 }}
                    />
                    <Text
                      style={[
                        styles.audiencePillText,
                        selectedAudience === 'verified_hubs' && styles.audiencePillTextActive,
                      ]}
                    >
                      Verified Hubs
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.audiencePill,
                      selectedAudience === 'nationwide' && styles.audiencePillActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedAudience('nationwide');
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="globe-outline"
                      size={16}
                      color={selectedAudience === 'nationwide' ? colors.primaryText : colors.textSecondary}
                      style={{ marginRight: 6 }}
                    />
                    <Text
                      style={[
                        styles.audiencePillText,
                        selectedAudience === 'nationwide' && styles.audiencePillTextActive,
                      ]}
                    >
                      All Tanzania
                    </Text>
                  </TouchableOpacity>
                </View>

                {selectedAudience === 'nationwide' ? (
                  <View style={styles.nationwideCard}>
                    <View style={styles.nationwideIconCircle}>
                      <Ionicons name="globe" size={26} color={colors.textPrimary} />
                    </View>
                    <Text style={styles.nationwideTitle}>Nationwide Automatic Reach</Text>
                    <Text style={styles.nationwideDesc}>
                      Your listing will be promoted across all regions in Tanzania, automatically prioritizing active buyers searching for your category.
                    </Text>
                  </View>
                ) : (
                  <>
                    {/* Selected Hubs Chips */}
                    {selectedHubs.length > 0 && (
                      <View style={styles.selectedHubsSection}>
                        <Text style={styles.sectionLabel}>
                          Selected Hubs ({selectedHubs.length}/5)
                        </Text>
                        <View style={styles.chipsWrap}>
                          {selectedHubs.map((hub) => (
                            <TouchableOpacity
                              key={hub}
                              style={styles.selectedHubChip}
                              onPress={() => handleToggleHub(hub)}
                              activeOpacity={0.8}
                            >
                              <Ionicons name="location-sharp" size={12} color={colors.primaryText} />
                              <Text style={styles.selectedHubChipText}>{hub}</Text>
                              <Ionicons name="close" size={14} color={colors.primaryText} />
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* Search Verified Commercial Hubs */}
                    <View style={styles.hubSearchWrap}>
                      <Ionicons name="search" size={18} color="#64748B" style={{ marginRight: 8 }} />
                      <TextInput
                        style={styles.hubSearchInput}
                        value={hubSearch}
                        onChangeText={handleHubSearchChange}
                        placeholder="Search verified hubs, wards or districts..."
                        placeholderTextColor="#94A3B8"
                      />
                      {hubSearch.length > 0 && (
                        <TouchableOpacity onPress={() => handleHubSearchChange('')}>
                          <Ionicons name="close-circle" size={18} color="#94A3B8" />
                        </TouchableOpacity>
                      )}
                    </View>

                    <Text style={styles.sectionLabel}>
                      {hubSearch.trim() ? 'Matching Hubs' : 'Popular Verified Hubs'}
                    </Text>

                    {isLoadingHubs ? (
                      <View style={{ paddingVertical: 28, alignItems: 'center' }}>
                        <ActivityIndicator color={colors.textPrimary} />
                      </View>
                    ) : dbLocations.length === 0 ? (
                      <View style={styles.emptyHubsBox}>
                        <Ionicons name="location-outline" size={28} color="#94A3B8" />
                        <Text style={styles.emptyHubsText}>No hubs found matching "{hubSearch}"</Text>
                      </View>
                    ) : (
                      <View style={styles.hubsListCard}>
                        {dbLocations.map((loc, idx) => {
                          const label = formatHubLabel(loc);
                          const isSel = selectedHubs.includes(label);
                          const subDetail = [loc.ward, loc.district, loc.region]
                            .filter(Boolean)
                            .join(' • ');
                          return (
                            <TouchableOpacity
                              key={loc.id}
                              style={[
                                styles.hubRow,
                                idx < dbLocations.length - 1 && styles.hubRowDivider,
                              ]}
                              onPress={() => handleToggleHub(label)}
                              activeOpacity={0.75}
                            >
                              <View
                                style={[
                                  styles.hubIconCircle,
                                  isSel && styles.hubIconCircleSelected,
                                ]}
                              >
                                <Ionicons
                                  name="location-sharp"
                                  size={14}
                                  color={isSel ? colors.primaryText : colors.textPrimary}
                                />
                              </View>
                              <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Text style={styles.hubRowName} numberOfLines={1}>
                                    {loc.name}
                                  </Text>
                                  {loc.is_popular_hub && (
                                    <View style={styles.popularHubTag}>
                                      <Text style={styles.popularHubTagText}>HUB</Text>
                                    </View>
                                  )}
                                </View>
                                {Boolean(subDetail) && (
                                  <Text style={styles.hubRowSub} numberOfLines={1}>
                                    {subDetail}
                                  </Text>
                                )}
                              </View>
                              <Ionicons
                                name={isSel ? 'checkmark-circle' : 'add-circle-outline'}
                                size={22}
                                color={isSel ? colors.textPrimary : colors.textMuted}
                              />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </>
                )}
              </>
            )}

            {/* ==================== STEP 3: DURATION, FORECAST & REVIEW ==================== */}
            {step === 3 && (
              <>
                {/* Obsidian Live Reach Forecast + Wallet Strip */}
                <View style={styles.forecastHeroCard}>
                  <View style={styles.forecastTopRow}>
                    <View>
                      <Text style={styles.forecastLabel}>ESTIMATED REACH</Text>
                      <Text style={styles.forecastValue}>{estimatedReachRange} buyers</Text>
                    </View>
                    <View style={styles.multiplierPill}>
                      <Ionicons
                        name="trending-up"
                        size={13}
                        color="#0F172A"
                        style={{ marginRight: 4 }}
                      />
                      <Text style={styles.multiplierText}>{selectedPlan.multiplier}</Text>
                    </View>
                  </View>

                  <View style={styles.forecastDivider} />

                  <View style={styles.walletSubRow}>
                    <View style={styles.walletStripBalRow}>
                      <Image
                        source={NIA_COIN_SVG}
                        style={{ width: 18, height: 18, marginRight: 6 }}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        priority="high"
                        transition={0}
                      />
                      <Text style={styles.walletStripBalVal}>
                        Balance: {coinsBalance.toLocaleString('en-US')} Coins
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={styles.walletTopUpPill}
                      onPress={() => {
                        triggerHaptic();
                        setShowInlineRecharge(true);
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="add" size={14} color="#0F172A" style={{ marginRight: 2 }} />
                      <Text style={styles.walletTopUpText}>Top Up</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* 3 Selectable Duration Tiers */}
                <Text style={styles.sectionLabel}>Choose Boost Duration</Text>
                <View style={styles.plansList}>
                  {BOOST_PLANS.map((plan) => {
                    const isSel = selectedPlan.id === plan.id;
                    return (
                      <TouchableOpacity
                        key={plan.id}
                        style={[styles.planCard, isSel && styles.planCardSelected]}
                        onPress={() => {
                          triggerHaptic();
                          setSelectedPlan(plan);
                        }}
                        activeOpacity={0.82}
                      >
                        {plan.popular && (
                          <View style={styles.popularBadge}>
                            <Text style={styles.popularBadgeText}>POPULAR</Text>
                          </View>
                        )}
                        <View style={styles.planLeft}>
                          <View style={[styles.planRadio, isSel && styles.planRadioSelected]}>
                            {isSel && <View style={styles.planRadioDot} />}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.planTitle}>{plan.title}</Text>
                            <Text style={styles.planSub}>{plan.subtitle}</Text>
                          </View>
                        </View>
                        <View style={styles.planPriceCol}>
                          <View style={styles.planCoinsRow}>
                            <Image
                              source={NIA_COIN_SVG}
                              style={{ width: 15, height: 15, marginRight: 4 }}
                              contentFit="contain"
                              cachePolicy="memory-disk"
                              transition={0}
                            />
                            <Text style={styles.planCoinsVal}>
                              {plan.coins.toLocaleString('en-US')}
                            </Text>
                          </View>
                          <Text style={styles.planFiatVal}>
                            {formatPlanFiat(plan.coins)}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Campaign Review Summary */}
                <Text style={styles.sectionLabel}>Campaign Summary</Text>
                <View style={styles.summaryCard}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Goal</Text>
                    <Text style={styles.summaryVal}>{selectedGoalObj.label}</Text>
                  </View>
                  <View style={styles.summaryDivider} />
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Target</Text>
                    <Text style={styles.summaryVal} numberOfLines={1}>
                      {targetSummaryText}
                    </Text>
                  </View>
                  <View style={styles.summaryDivider} />
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Duration</Text>
                    <Text style={styles.summaryVal}>{selectedPlan.title}</Text>
                  </View>
                </View>

                {/* Low Balance Alert */}
                {!hasEnoughCoins && (
                  <View style={styles.lowBalanceBanner}>
                    <Ionicons
                      name="information-circle"
                      size={18}
                      color="#B45309"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.lowBalanceText}>
                      You need{' '}
                      <Text style={{ fontWeight: '800' }}>
                        {deficitCoins.toLocaleString('en-US')} more Coins
                      </Text>{' '}
                      to launch this boost. Tap below to recharge instantly.
                    </Text>
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Sticky Bottom Footer */}
          <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            {step === 1 ? (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setStep(2);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.primaryBtnText}>Next</Text>
              </TouchableOpacity>
            ) : step === 2 ? (
              <TouchableOpacity
                style={[styles.primaryBtn, !canProceedStep2 && styles.primaryBtnDisabled]}
                disabled={!canProceedStep2}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setStep(3);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.primaryBtnText}>Next</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.primaryBtn, isBoosting && { opacity: 0.65 }]}
                onPress={handleActionPress}
                disabled={isBoosting}
                activeOpacity={0.88}
              >
                {isBoosting ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : hasEnoughCoins ? (
                  <View style={styles.btnInlineRow}>
                    <Ionicons name="flash" size={17} color="#EAB308" style={{ marginRight: 6 }} />
                    <Text style={styles.primaryBtnText}>
                      {activeBoostRemainingText ? 'Extend Boost' : 'Activate Boost'} ·{' '}
                      {selectedPlan.coins.toLocaleString('en-US')} Coins
                    </Text>
                  </View>
                ) : (
                  <View style={styles.btnInlineRow}>
                    <Ionicons
                      name="wallet-outline"
                      size={18}
                      color={colors.primaryText}
                      style={{ marginRight: 7 }}
                    />
                    <Text style={styles.primaryBtnText}>Recharge Coins</Text>
                  </View>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      {/* IN-FLOW STACKED COIN RECHARGE (Renders directly ON TOP of Boost Step 3 — zero cut-off) */}
      <CoinRechargeModal
        inline={true}
        visible={showInlineRecharge}
        onClose={() => setShowInlineRecharge(false)}
        sellerId={sellerId}
        coinsBalance={coinsBalance}
        onRechargeSuccess={() => {
          onRefreshWallet?.();
        }}
        onRefreshWallet={onRefreshWallet}
      />
    </View>
  );

  if (inline) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 200 }]}>
        {studioBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleBack}
    >
      {studioBody}
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.bg,
  },
  headerBackBtn: {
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
  },
  stepPill: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  progressTrack: {
    width: '100%',
    height: 3,
    backgroundColor: colors.borderSubtle,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primaryBg,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 28,
  },
  stepHeadline: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  stepSubheadline: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: 18,
  },
  activeBoostBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.success,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  activeBoostBannerText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.success,
    lineHeight: 17,
  },
  productHeroBlock: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 24,
  },
  productHeroImage: {
    width: 148,
    height: 148,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  productHeroFallback: {
    width: 148,
    height: 148,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  productHeroTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
    paddingHorizontal: 16,
  },
  productHeroPrice: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  step1GoalsSection: {
    marginTop: 8,
  },
  stepHeadlineCentered: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 5,
  },
  stepSubheadlineCentered: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 10,
  },
  goalsList: {
    gap: 10,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
  },
  goalRowSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  goalIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalIconWrapSelected: {
    backgroundColor: colors.primaryBg,
  },
  goalTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  recTag: {
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  recTagText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: colors.primaryText,
    letterSpacing: 0.4,
  },
  goalDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  audienceRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  audiencePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: 14,
    borderWidth: 1.4,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
  },
  audiencePillActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  audiencePillText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  audiencePillTextActive: {
    color: colors.primaryText,
  },
  nationwideCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 22,
    alignItems: 'center',
    marginTop: 6,
  },
  nationwideIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  nationwideTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  nationwideDesc: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  selectedHubsSection: {
    marginBottom: 14,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  selectedHubChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    gap: 5,
  },
  selectedHubChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primaryText,
  },
  hubSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: 13,
    height: 46,
    marginBottom: 16,
  },
  hubSearchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  hubsListCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 11,
  },
  hubRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  hubIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubIconCircleSelected: {
    backgroundColor: colors.primaryBg,
  },
  hubRowName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  popularHubTag: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  popularHubTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.4,
  },
  hubRowSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  emptyHubsBox: {
    alignItems: 'center',
    paddingVertical: 30,
    gap: 8,
  },
  emptyHubsText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  forecastHeroCard: {
    backgroundColor: colors.heroCardBg,
    borderRadius: 18,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  forecastTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  forecastLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.6)',
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  forecastValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  multiplierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  multiplierText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  forecastDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginVertical: 13,
  },
  walletSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  walletStripBalRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletStripBalVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.9)',
  },
  walletTopUpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
  },
  walletTopUpText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  plansList: {
    gap: 11,
    marginBottom: 20,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.cardBg,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: 14,
    position: 'relative',
  },
  planCardSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  popularBadge: {
    position: 'absolute',
    top: -9,
    right: 14,
    backgroundColor: colors.primaryBg,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  popularBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.primaryText,
    letterSpacing: 0.6,
  },
  planLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 11,
    paddingRight: 10,
  },
  planRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planRadioSelected: {
    borderColor: colors.outlineStroke,
  },
  planRadioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primaryBg,
  },
  planTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  planSub: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  planPriceCol: {
    alignItems: 'flex-end',
  },
  planCoinsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  planCoinsVal: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  planFiatVal: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 12,
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  summaryKey: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  summaryVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
    flexShrink: 1,
    textAlign: 'right',
  },
  lowBalanceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  lowBalanceText: {
    flex: 1,
    fontSize: 12.5,
    color: '#F59E0B',
    lineHeight: 18,
  },
  stickyFooter: {
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  primaryBtn: {
    backgroundColor: colors.primaryBg,
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.42,
  },
  btnInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  primaryBtnText: {
    color: colors.primaryText,
    fontSize: 15.5,
    fontWeight: '800',
  },
  successRoot: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: colors.bg,
  },
  successCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  successHalo: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  successTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6,
    textAlign: 'center',
  },
  successSub: {
    fontSize: 14.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  successReceiptCard: {
    width: '100%',
    backgroundColor: colors.heroCardBg,
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  successReceiptLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.62)',
    letterSpacing: 0.8,
  },
  successBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  successBalanceVal: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  successDivider: {
    width: '100%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginVertical: 16,
  },
  successMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  successMetaLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.58)',
    marginBottom: 2,
  },
  successMetaVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
