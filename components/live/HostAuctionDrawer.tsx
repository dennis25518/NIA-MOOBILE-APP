import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeListingTitle } from '../../lib/core/textNormalize';
import { formatLiveTzs, LiveSalesSummary } from '../../lib/live/liveAuctionService';

const BID_STEPS = [1000, 2000, 5000, 10000] as const;
const TIMER_OPTIONS = [15, 30, 60] as const;

const getListingThumb = (item: any): string | null => {
  if (!item) return null;
  if (item.thumbnail_url) return String(item.thumbnail_url);
  if (Array.isArray(item.images) && item.images[0]) return String(item.images[0]);
  if (item.image_url) return String(item.image_url);
  return null;
};

const getListingPriceNum = (item: any): number => {
  if (!item) return 0;
  const raw = item.price_tzs ?? item.price;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const parsed = parseInt(String(raw || '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

interface HostAuctionDrawerProps {
  visible: boolean;
  myListings: any[];
  salesSummary?: LiveSalesSummary;
  isSetupMode?: boolean;
  submitting?: boolean;
  onClose: () => void;
  onStartAuction: (payload: {
    title: string;
    startingPriceTzs: number;
    minIncrementTzs: number;
    durationSec: number;
    listingId?: string | null;
    imageUrl?: string | null;
    category?: string | null;
  }) => void;
  onStartBuyNow: (payload: {
    title: string;
    priceTzs: number;
    quantity: number;
    listingId?: string | null;
    imageUrl?: string | null;
    category?: string | null;
  }) => void;
}

export const HostAuctionDrawer: React.FC<HostAuctionDrawerProps> = ({
  visible,
  myListings,
  salesSummary,
  isSetupMode = false,
  submitting = false,
  onClose,
  onStartAuction,
  onStartBuyNow,
}) => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(Math.max(0, e.endCoordinates?.height || 0));
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);

  const [mode, setMode] = useState<'auction' | 'buy_now'>('auction');
  const [source, setSource] = useState<'listing' | 'quick'>(() =>
    myListings.length > 0 ? 'listing' : 'quick'
  );
  const [selectedListingId, setSelectedListingId] = useState<string | null>(
    myListings[0]?.id ? String(myListings[0].id) : null
  );
  const [quickTitle, setQuickTitle] = useState('');
  const [priceInput, setPriceInput] = useState(() => {
    const p = getListingPriceNum(myListings[0]);
    return p > 0 ? String(p) : '10000';
  });
  const [bidStep, setBidStep] = useState<number>(2000);
  const [durationSec, setDurationSec] = useState<number>(30);
  const [quantity, setQuantity] = useState<number>(1);
  const [errorText, setErrorText] = useState<string | null>(null);

  const selectedListing = useMemo(
    () =>
      source === 'listing'
        ? myListings.find((l) => String(l.id) === String(selectedListingId)) || null
        : null,
    [myListings, selectedListingId, source]
  );

  if (!visible) return null;

  const triggerHaptic = () => {
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const handleSelectListing = (item: any) => {
    triggerHaptic();
    setSource('listing');
    setSelectedListingId(String(item.id));
    setErrorText(null);
    const p = getListingPriceNum(item);
    if (p > 0) {
      setPriceInput(String(p));
    }
  };

  const parsedPrice = parseInt(priceInput.replace(/[^\d]/g, ''), 10) || 0;

  const handleSubmit = () => {
    const resolvedTitle =
      source === 'quick'
        ? quickTitle.trim()
        : sanitizeListingTitle(selectedListing?.title, '');

    if (!resolvedTitle) {
      setErrorText(
        source === 'quick'
          ? 'Enter a short name for this quick item.'
          : 'Pick a product or switch to Quick Item.'
      );
      return;
    }

    if (parsedPrice < 500) {
      setErrorText('Price must be at least TZS 500.');
      return;
    }

    setErrorText(null);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}

    const common = {
      title: resolvedTitle,
      listingId: selectedListing?.id ? String(selectedListing.id) : null,
      imageUrl: getListingThumb(selectedListing),
      category: selectedListing?.category || 'general',
    };

    if (mode === 'auction') {
      onStartAuction({
        ...common,
        startingPriceTzs: parsedPrice,
        minIncrementTzs: bidStep,
        durationSec,
      });
    } else {
      onStartBuyNow({
        ...common,
        priceTzs: parsedPrice,
        quantity,
      });
    }
  };

  const topSafeLimit = Math.max(insets.top, 20) + 12;
  const availableHeight = Math.max(300, windowHeight - topSafeLimit);
  const sheetHeight = Math.min(availableHeight, Math.round(windowHeight * 0.78));

  return (
    <View style={styles.overlay}>
      <TouchableWithoutFeedback
        onPress={() => {
          Keyboard.dismiss();
          onClose();
        }}
      >
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <View
        style={[
          styles.sheet,
          {
            height: sheetHeight,
            maxHeight: availableHeight,
            paddingBottom: Math.max(insets.bottom, 20) + 8,
          },
        ]}
      >
        <View style={styles.handle} />

        <View style={styles.header}>
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.title}>
              {isSetupMode ? 'Set Up First Item' : 'Sell Live'}
            </Text>
            {salesSummary && salesSummary.soldCount > 0 ? (
              <Text style={styles.headerSub}>
                {salesSummary.soldCount} sold · {formatLiveTzs(salesSummary.totalRevenueTzs)}
              </Text>
            ) : null}
          </View>
          <TouchableOpacity
            style={styles.closeCircleBtn}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

          {/* MODE SEGMENT: LIVE AUCTION | BUY IT NOW (MONOCHROME B&W) */}
          <View style={styles.modeRow}>
            <TouchableOpacity
              style={[styles.modeBtn, mode === 'auction' && styles.modeBtnActive]}
              onPress={() => {
                triggerHaptic();
                setMode('auction');
                setErrorText(null);
              }}
              activeOpacity={0.85}
            >
              <Ionicons
                name="flash"
                size={15}
                color={mode === 'auction' ? colors.primaryText : colors.textSecondary}
              />
              <Text
                style={[styles.modeBtnText, mode === 'auction' && styles.modeBtnTextActive]}
              >
                Live Auction
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modeBtn, mode === 'buy_now' && styles.modeBtnActive]}
              onPress={() => {
                triggerHaptic();
                setMode('buy_now');
                setErrorText(null);
              }}
              activeOpacity={0.85}
            >
              <Ionicons
                name="bag-handle"
                size={15}
                color={mode === 'buy_now' ? colors.primaryText : colors.textSecondary}
              />
              <Text
                style={[styles.modeBtnText, mode === 'buy_now' && styles.modeBtnTextActive]}
              >
                Buy It Now
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 24 : 20 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* SOURCE TOGGLE: EXISTING LISTINGS | QUICK ITEM */}
            <View style={styles.sourceHeader}>
              <Text style={styles.sectionLabel}>ITEM</Text>
              <TouchableOpacity
                style={[
                  styles.quickToggleBtn,
                  source === 'quick' && styles.quickToggleBtnActive,
                ]}
                onPress={() => {
                  triggerHaptic();
                  setSource((prev) => (prev === 'quick' ? 'listing' : 'quick'));
                  setErrorText(null);
                }}
                activeOpacity={0.82}
              >
                <Ionicons
                  name={source === 'quick' ? 'grid-outline' : 'add-circle-outline'}
                  size={14}
                  color={source === 'quick' ? colors.primaryText : colors.textPrimary}
                />
                <Text
                  style={[
                    styles.quickToggleText,
                    source === 'quick' && styles.quickToggleTextActive,
                  ]}
                >
                  {source === 'quick' ? 'Pick Listing' : 'Quick Item'}
                </Text>
              </TouchableOpacity>
            </View>

            {source === 'quick' || myListings.length === 0 ? (
              <TextInput
                style={styles.input}
                placeholder="Item name (e.g. Vintage Nike Jacket)"
                placeholderTextColor={colors.textMuted}
                value={quickTitle}
                onChangeText={(t) => {
                  setQuickTitle(t);
                  setErrorText(null);
                }}
                maxLength={80}
                returnKeyType="done"
                onSubmitEditing={() => Keyboard.dismiss()}
              />
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.listingsRow}
              >
                {myListings.map((item) => {
                  const thumb = getListingThumb(item);
                  const active = String(item.id) === String(selectedListingId);
                  return (
                    <TouchableOpacity
                      key={String(item.id)}
                      style={[styles.listingChip, active && styles.listingChipActive]}
                      onPress={() => handleSelectListing(item)}
                      activeOpacity={0.82}
                    >
                      {thumb ? (
                        <Image
                          source={{ uri: thumb }}
                          style={styles.listingChipThumb}
                          contentFit="cover"
                        />
                      ) : (
                        <View style={styles.listingChipThumbPlaceholder}>
                          <Ionicons name="bag-outline" size={16} color={colors.textMuted} />
                        </View>
                      )}
                      <View style={{ flexShrink: 1 }}>
                        <Text
                          style={[
                            styles.listingChipTitle,
                            active && styles.listingChipTitleActive,
                          ]}
                          numberOfLines={1}
                        >
                          {sanitizeListingTitle(item.title, 'Listing')}
                        </Text>
                        <Text
                          style={[
                            styles.listingChipPrice,
                            active && styles.listingChipPriceActive,
                          ]}
                          numberOfLines={1}
                        >
                          {formatLiveTzs(getListingPriceNum(item))}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* PRICE */}
            <Text style={[styles.sectionLabel, { marginTop: 18 }]}>
              {mode === 'auction' ? 'STARTING PRICE (TZS)' : 'PRICE (TZS)'}
            </Text>
            <TextInput
              style={styles.priceInput}
              keyboardType="number-pad"
              placeholder="10000"
              placeholderTextColor={colors.textMuted}
              value={priceInput}
              onChangeText={(t) => {
                setPriceInput(t.replace(/[^\d]/g, ''));
                setErrorText(null);
              }}
              maxLength={9}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
            />

            {mode === 'auction' ? (
              <>
                <Text style={[styles.sectionLabel, { marginTop: 18 }]}>BID STEP</Text>
                <View style={styles.chipsWrap}>
                  {BID_STEPS.map((step) => {
                    const active = bidStep === step;
                    return (
                      <TouchableOpacity
                        key={step}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => {
                          triggerHaptic();
                          setBidStep(step);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          +{step.toLocaleString('en-US')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { marginTop: 18 }]}>TIMER</Text>
                <View style={styles.chipsWrap}>
                  {TIMER_OPTIONS.map((sec) => {
                    const active = durationSec === sec;
                    return (
                      <TouchableOpacity
                        key={sec}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => {
                          triggerHaptic();
                          setDurationSec(sec);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {sec}s
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <View style={styles.qtyRow}>
                <Text style={styles.sectionLabel}>STOCK QUANTITY</Text>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => {
                      triggerHaptic();
                      setQuantity((q) => Math.max(1, q - 1));
                    }}
                  >
                    <Ionicons name="remove" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.stepperVal}>{quantity}</Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => {
                      triggerHaptic();
                      setQuantity((q) => Math.min(50, q + 1));
                    }}
                  >
                    <Ionicons name="add" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {Boolean(errorText) && <Text style={styles.errorText}>{errorText}</Text>}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
            onPress={handleSubmit}
            disabled={submitting}
            activeOpacity={0.88}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Text style={styles.submitBtnText}>
                {isSetupMode
                  ? mode === 'auction'
                    ? 'Queue Auction for Live'
                    : 'Queue Buy It Now'
                  : mode === 'auction'
                    ? 'Start Live Auction'
                    : 'Pin Buy It Now'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 520,
      elevation: 520,
      justifyContent: 'flex-end',
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(0, 0, 0, 0.52)',
    },
    sheet: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: 20,
      paddingTop: 12,
      borderTopWidth: isDark ? 1 : 0,
      borderColor: colors.border,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: 16,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    title: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    headerSub: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 2,
    },
    closeCircleBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modeRow: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 4,
      gap: 6,
      marginBottom: 18,
    },
    modeBtn: {
      flex: 1,
      height: 42,
      borderRadius: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    modeBtnActive: {
      backgroundColor: colors.primaryBg,
    },
    modeBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    modeBtnTextActive: {
      color: colors.primaryText,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingBottom: 20,
    },
    sourceHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    sectionLabel: {
      fontSize: 11.5,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.6,
    },
    quickToggleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    quickToggleBtnActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    quickToggleText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    quickToggleTextActive: {
      color: colors.primaryText,
    },
    listingsRow: {
      gap: 10,
      paddingVertical: 2,
    },
    listingChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 8,
      paddingRight: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      maxWidth: 210,
    },
    listingChipActive: {
      borderColor: colors.primaryBg,
      backgroundColor: colors.primaryBg,
    },
    listingChipThumb: {
      width: 44,
      height: 44,
      borderRadius: 9,
      backgroundColor: colors.cardBg,
    },
    listingChipThumbPlaceholder: {
      width: 44,
      height: 44,
      borderRadius: 9,
      backgroundColor: colors.cardBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listingChipTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    listingChipTitleActive: {
      color: colors.primaryText,
    },
    listingChipPrice: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: 2,
    },
    listingChipPriceActive: {
      color: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.78)',
    },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 15,
      color: colors.textPrimary,
    },
    priceInput: {
      marginTop: 8,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    chipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 9,
      marginTop: 9,
    },
    chip: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    chipActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    chipText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    chipTextActive: {
      color: colors.primaryText,
    },
    qtyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 22,
      marginBottom: 4,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      padding: 4,
      gap: 10,
    },
    stepperBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperVal: {
      minWidth: 28,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    errorText: {
      marginTop: 12,
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
    },
    submitBtn: {
      marginTop: 12,
      height: 52,
      borderRadius: 999,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    submitBtnDisabled: {
      opacity: 0.55,
    },
    submitBtnText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
