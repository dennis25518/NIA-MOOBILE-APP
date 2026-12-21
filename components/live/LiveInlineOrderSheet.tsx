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
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import {
  computeNextMinBid,
  formatLiveTzs,
  LiveAuctionRecord,
} from '../../lib/live/liveAuctionService';

export type LiveInlineSheetMode =
  | 'buy_now'
  | 'winner_confirm'
  | 'phone_gate'
  | 'custom_bid'
  | null;

interface LiveInlineOrderSheetProps {
  mode: LiveInlineSheetMode;
  auction: LiveAuctionRecord | null;
  defaultName: string;
  defaultPhone: string;
  defaultLocation?: string;
  submitting?: boolean;
  onClose: () => void;
  onSubmitBuyNow: (payload: {
    quantity: number;
    fulfillment: 'pickup' | 'delivery';
    buyerName: string;
    buyerPhone: string;
    location: string;
    notes: string;
  }) => void;
  onSubmitWinnerConfirm: (payload: {
    fulfillment: 'pickup' | 'delivery';
    buyerPhone: string;
    location: string;
    notes: string;
  }) => void;
  onSubmitPhoneGate: (phone: string) => void;
  onSubmitCustomBid: (amountTzs: number) => void;
}

export const LiveInlineOrderSheet: React.FC<LiveInlineOrderSheetProps> = ({
  mode,
  auction,
  defaultName,
  defaultPhone,
  defaultLocation = '',
  submitting = false,
  onClose,
  onSubmitBuyNow,
  onSubmitWinnerConfirm,
  onSubmitPhoneGate,
  onSubmitCustomBid,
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

  const minBid = computeNextMinBid(auction);
  const [quantity, setQuantity] = useState(1);
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>('pickup');
  const [buyerName, setBuyerName] = useState(defaultName);
  const [buyerPhone, setBuyerPhone] = useState(defaultPhone);
  const [location, setLocation] = useState(defaultLocation);
  const [notes, setNotes] = useState('');
  const [customBidInput, setCustomBidInput] = useState(minBid > 0 ? String(minBid) : '');
  const [errorText, setErrorText] = useState<string | null>(null);

  if (!mode || !auction) return null;

  const maxQty = Math.max(1, Number(auction.quantity_remaining || 1));
  const unitPrice = Math.max(0, Number(auction.current_price_tzs || 0));
  const totalPrice = unitPrice * quantity;
  const parsedCustomBid = parseInt(customBidInput.replace(/[^\d]/g, ''), 10) || 0;

  const triggerHaptic = () => {
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const handleAction = () => {
    setErrorText(null);
    if (mode === 'phone_gate') {
      const clean = buyerPhone.trim();
      if (clean.replace(/[^\d]/g, '').length < 9) {
        setErrorText('Enter a valid phone number so sellers can reach you.');
        return;
      }
      onSubmitPhoneGate(clean);
      return;
    }

    if (mode === 'custom_bid') {
      if (parsedCustomBid < minBid) {
        setErrorText(`Minimum bid right now is ${formatLiveTzs(minBid)}.`);
        return;
      }
      onSubmitCustomBid(parsedCustomBid);
      return;
    }

    if (!buyerPhone.trim()) {
      setErrorText('Phone number is required.');
      return;
    }

    if (fulfillment === 'delivery' && !location.trim()) {
      setErrorText('Enter your delivery area or street.');
      return;
    }

    if (mode === 'buy_now') {
      onSubmitBuyNow({
        quantity: Math.min(quantity, maxQty),
        fulfillment,
        buyerName: buyerName.trim() || defaultName || 'Buyer',
        buyerPhone: buyerPhone.trim(),
        location: location.trim(),
        notes: notes.trim(),
      });
      return;
    }

    onSubmitWinnerConfirm({
      fulfillment,
      buyerPhone: buyerPhone.trim(),
      location: location.trim(),
      notes: notes.trim(),
    });
  };

  const titleMap: Record<Exclude<LiveInlineSheetMode, null>, string> = {
    buy_now: 'Buy It Now',
    winner_confirm: 'You Won!',
    phone_gate: 'Add Phone to Bid',
    custom_bid: 'Place Custom Bid',
  };

  const topSafeLimit = Math.max(insets.top, 20) + 12;
  const availableHeight = Math.max(280, windowHeight - topSafeLimit);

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
            maxHeight: availableHeight,
            paddingBottom:
              keyboardHeight > 0
                ? keyboardHeight + 16
                : Math.max(insets.bottom, 20) + 8,
          },
        ]}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={styles.title}>{titleMap[mode]}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {auction.title}
              {mode === 'winner_confirm' ? ` · ${formatLiveTzs(unitPrice)}` : ''}
            </Text>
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

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {mode === 'phone_gate' && (
              <View style={styles.body}>
                <Text style={styles.helperText}>
                  Add your phone number once so sellers can confirm pickup or delivery if you win.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 0712 345 678"
                  placeholderTextColor={colors.textMuted}
                  value={buyerPhone}
                  onChangeText={(t) => {
                    setBuyerPhone(t);
                    setErrorText(null);
                  }}
                  keyboardType="phone-pad"
                  autoFocus
                />
              </View>
            )}

            {mode === 'custom_bid' && (
              <View style={styles.body}>
                <Text style={styles.helperText}>
                  Minimum next bid:{' '}
                  <Text style={{ fontWeight: '800', color: colors.textPrimary }}>
                    {formatLiveTzs(minBid)}
                  </Text>
                </Text>
                <View style={styles.jumpChipsRow}>
                  {[0, 5000, 10000, 20000].map((extra) => {
                    const val = minBid + extra;
                    return (
                      <TouchableOpacity
                        key={extra}
                        style={[
                          styles.jumpChip,
                          parsedCustomBid === val && styles.jumpChipActive,
                        ]}
                        onPress={() => {
                          triggerHaptic();
                          setCustomBidInput(String(val));
                          setErrorText(null);
                        }}
                      >
                        <Text
                          style={[
                            styles.jumpChipText,
                            parsedCustomBid === val && styles.jumpChipTextActive,
                          ]}
                        >
                          {extra === 0 ? 'Min' : `+${extra.toLocaleString('en-US')}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TextInput
                  style={styles.bigPriceInput}
                  keyboardType="number-pad"
                  value={customBidInput}
                  onChangeText={(t) => {
                    setCustomBidInput(t.replace(/[^\d]/g, ''));
                    setErrorText(null);
                  }}
                  placeholder={String(minBid)}
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            )}

            {(mode === 'buy_now' || mode === 'winner_confirm') && (
              <View style={styles.body}>
                {mode === 'buy_now' && (
                  <View style={styles.qtyRow}>
                    <Text style={styles.priceLabel}>{formatLiveTzs(totalPrice)}</Text>
                    <View style={styles.stepper}>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => {
                          triggerHaptic();
                          setQuantity((q) => Math.max(1, q - 1));
                        }}
                      >
                        <Ionicons name="remove" size={17} color={colors.textPrimary} />
                      </TouchableOpacity>
                      <Text style={styles.stepperVal}>{quantity}</Text>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => {
                          triggerHaptic();
                          setQuantity((q) => Math.min(maxQty, q + 1));
                        }}
                      >
                        <Ionicons name="add" size={17} color={colors.textPrimary} />
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                <View style={styles.toggleRow}>
                  <TouchableOpacity
                    style={[styles.toggleBtn, fulfillment === 'pickup' && styles.toggleBtnActive]}
                    onPress={() => {
                      triggerHaptic();
                      setFulfillment('pickup');
                    }}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        fulfillment === 'pickup' && styles.toggleTextActive,
                      ]}
                    >
                      Pickup
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.toggleBtn,
                      fulfillment === 'delivery' && styles.toggleBtnActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setFulfillment('delivery');
                    }}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        fulfillment === 'delivery' && styles.toggleTextActive,
                      ]}
                    >
                      Delivery
                    </Text>
                  </TouchableOpacity>
                </View>

                {fulfillment === 'delivery' && (
                  <TextInput
                    style={styles.input}
                    placeholder="Delivery area or street"
                    placeholderTextColor={colors.textMuted}
                    value={location}
                    onChangeText={(t) => {
                      setLocation(t);
                      setErrorText(null);
                    }}
                  />
                )}

                {mode === 'buy_now' && (
                  <TextInput
                    style={styles.input}
                    placeholder="Your name"
                    placeholderTextColor={colors.textMuted}
                    value={buyerName}
                    onChangeText={setBuyerName}
                  />
                )}

                <TextInput
                  style={styles.input}
                  placeholder="Phone number (required)"
                  placeholderTextColor={colors.textMuted}
                  value={buyerPhone}
                  onChangeText={(t) => {
                    setBuyerPhone(t);
                    setErrorText(null);
                  }}
                  keyboardType="phone-pad"
                />

                <TextInput
                  style={styles.input}
                  placeholder="Optional note for seller"
                  placeholderTextColor={colors.textMuted}
                  value={notes}
                  onChangeText={setNotes}
                  maxLength={160}
                />
              </View>
            )}

            {Boolean(errorText) && <Text style={styles.errorText}>{errorText}</Text>}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
            onPress={handleAction}
            disabled={submitting}
            activeOpacity={0.88}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Text style={styles.submitText}>
                {mode === 'phone_gate'
                  ? 'Save & Bid'
                  : mode === 'custom_bid'
                    ? `Bid ${formatLiveTzs(parsedCustomBid || minBid)}`
                    : mode === 'buy_now'
                      ? `Confirm Purchase · ${formatLiveTzs(totalPrice)}`
                      : 'Confirm Pickup / Delivery'}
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
      zIndex: 540,
      elevation: 540,
      justifyContent: 'flex-end',
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.7)' : 'rgba(0, 0, 0, 0.5)',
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
      marginBottom: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    title: {
      fontSize: 19,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.2,
    },
    subtitle: {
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
    scrollContent: {
      paddingBottom: 12,
    },
    body: {
      gap: 11,
    },
    helperText: {
      fontSize: 13.5,
      color: colors.textSecondary,
      lineHeight: 20,
    },
    qtyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 2,
    },
    priceLabel: {
      fontSize: 21,
      fontWeight: '900',
      color: colors.textPrimary,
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
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperVal: {
      minWidth: 26,
      textAlign: 'center',
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    toggleRow: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 4,
      gap: 6,
    },
    toggleBtn: {
      flex: 1,
      height: 40,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    toggleBtnActive: {
      backgroundColor: colors.primaryBg,
    },
    toggleText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    toggleTextActive: {
      color: colors.primaryText,
    },
    jumpChipsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    jumpChip: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    jumpChipActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    jumpChipText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    jumpChipTextActive: {
      color: colors.primaryText,
    },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 13,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 14.5,
      color: colors.textPrimary,
    },
    bigPriceInput: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 13,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 21,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    errorText: {
      marginTop: 10,
      fontSize: 12.5,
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
    submitText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
