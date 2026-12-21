import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { supabase } from '../../lib/core/supabase';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';
import { setLocalBuyerOrderStatus } from '../../lib/commerce/orderStatusStore';
import { sendPushNotification } from '../../lib/notifications/pushService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ORDER_PICKUP_QUICK_NOTES = [
  'Need today',
  'Call before coming',
  'Pay on pickup',
] as const;

const ORDER_DELIVERY_QUICK_NOTES = [
  'Need today',
  'Call before coming',
  'Cash on delivery',
] as const;

const DEFAULT_THUMB_FALLBACK =
  'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp';

const formatLocation = (loc: string | null | undefined) => {
  if (!loc) return 'Dar es Salaam, Tanzania';
  const parts = String(loc)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 2) {
    return parts.slice(0, 2).join(', ');
  }
  return parts.join(', ') || 'Dar es Salaam, Tanzania';
};

const parsePriceNum = (raw: any): number => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const parsed = parseInt(String(raw ?? '').replace(/[^0-9]/g, ''), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const formatTzs = (amount: number): string => {
  return `TZS ${Math.round(amount).toLocaleString('en-US')}`;
};

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    void Haptics.impactAsync(style);
  } catch {}
};

interface DirectCheckoutSheetProps {
  visible: boolean;
  listing: any | null;
  currentSeller: SellerProfile | null;
  onClose: () => void;
  onOrderSuccess?: (payload: { title: string; subtitle: string }) => void;
}

/**
 * Full-page right-to-left Checkout screen launched directly over Video / Reels
 * (or any tab) without opening Listing Details first.
 */
export const DirectCheckoutSheet: React.FC<DirectCheckoutSheetProps> = ({
  visible,
  listing,
  currentSeller,
  onClose,
  onOrderSuccess,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [isMounted, setIsMounted] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;

  const [orderQuantity, setOrderQuantity] = useState(1);
  const [orderFulfillment, setOrderFulfillment] = useState<'pickup' | 'delivery'>('pickup');
  const [isEditingOrderContact, setIsEditingOrderContact] = useState(false);
  const [selectedOrderQuickNotes, setSelectedOrderQuickNotes] = useState<string[]>([]);
  const [orderBuyerName, setOrderBuyerName] = useState('');
  const [orderBuyerPhone, setOrderBuyerPhone] = useState('');
  const [orderLocation, setOrderLocation] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  const isSubmittingOrderRef = useRef(false);
  isSubmittingOrderRef.current = isSubmittingOrder;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const listingId = listing?.id ? String(listing.id) : '';

  useEffect(() => {
    if (visible && listing) {
      const prefilledPhone = currentSeller?.phone || currentSeller?.whatsapp_phone || '';
      setOrderBuyerName(currentSeller?.full_name || '');
      setOrderBuyerPhone(prefilledPhone);
      setOrderLocation(currentSeller?.location || '');
      setOrderQuantity(1);
      setOrderFulfillment('pickup');
      setSelectedOrderQuickNotes([]);
      setOrderNotes('');
      setIsEditingOrderContact(!prefilledPhone.trim());
      setIsSubmittingOrder(false);
      setIsMounted(true);
      anim.stopAnimation();
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (isMounted) {
      anim.stopAnimation();
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setIsMounted(false);
      });
    }
  }, [visible, listingId, currentSeller, anim, isMounted, listing]);

  const handleClose = useCallback(
    (skipHaptic = false) => {
      if (isSubmittingOrderRef.current) return;
      if (!skipHaptic) triggerHaptic();
      anim.stopAnimation();
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          onCloseRef.current();
        }
      });
    },
    [anim]
  );

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, handleClose]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !isSubmittingOrderRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(0, Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH));
        anim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          triggerHaptic();
          Animated.timing(anim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              onCloseRef.current();
            }
          });
        } else {
          Animated.timing(anim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(anim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const handleSelectFulfillment = (mode: 'pickup' | 'delivery') => {
    if (mode === orderFulfillment) return;
    triggerHaptic();
    setOrderFulfillment(mode);
    setSelectedOrderQuickNotes((prev) =>
      prev.filter((chip) =>
        mode === 'pickup' ? chip !== 'Cash on delivery' : chip !== 'Pay on pickup'
      )
    );
  };

  const handleToggleQuickNote = (chip: string) => {
    triggerHaptic();
    setSelectedOrderQuickNotes((prev) =>
      prev.includes(chip) ? prev.filter((item) => item !== chip) : [...prev, chip]
    );
  };

  const handleAdjustQuantity = (delta: number) => {
    setOrderQuantity((prev) => {
      const next = Math.max(1, Math.min(99, prev + delta));
      if (next !== prev) triggerHaptic();
      return next;
    });
  };

  if (!isMounted || !listing) return null;

  const seller = listing.sellers || {
    id: listing.seller_id,
    full_name: 'Nia Seller',
    location: listing.location || null,
    is_verified: false,
  };
  const orderUnitPriceNum = parsePriceNum(listing.price_tzs ?? listing.price);
  const orderTotalPriceNum = orderUnitPriceNum > 0 ? orderUnitPriceNum * orderQuantity : 0;
  const thumbUri =
    listing.thumbnail_url ||
    (Array.isArray(listing.images) && listing.images[0]
      ? listing.images[0]
      : listing.image_url || DEFAULT_THUMB_FALLBACK);

  const handleSubmitOrder = async () => {
    if (!orderBuyerPhone.trim()) {
      setIsEditingOrderContact(true);
      Alert.alert(
        'Phone Required',
        'Please enter your contact phone number so the seller can confirm your order.'
      );
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingOrder(true);

    try {
      const targetSeller = listing.sellers || {};
      const targetSellerId = listing.seller_id || targetSeller.id;
      const totalPriceNum = orderUnitPriceNum > 0 ? orderUnitPriceNum * orderQuantity : null;
      const fulfillmentLabel = orderFulfillment === 'pickup' ? 'Pickup' : 'Delivery';
      const resolvedLocation =
        orderFulfillment === 'pickup'
          ? targetSeller.location
            ? `Pickup (${formatLocation(targetSeller.location)})`
            : 'Pickup'
          : orderLocation.trim() || 'Dar es Salaam';

      const cleanListingTitle = sanitizeListingTitle(listing.title, 'Product Item');
      const orderPayload: any = {
        buyer_id: currentSeller?.id ? String(currentSeller.id) : null,
        buyer_phone: orderBuyerPhone.trim(),
        item_requested: cleanListingTitle,
        category: listing.category || 'general',
        budget_tzs: totalPriceNum,
        location: resolvedLocation,
        status: 'direct_order',
        order_status: 'pending',
        source: 'app-order',
        seller_id: targetSellerId || null,
        matched_listing_id: listing.id,
        matched_at: new Date().toISOString(),
        claimed_count: 1,
        max_claims: 1,
        claimed_seller_ids: targetSellerId ? [targetSellerId] : [],
        notes:
          [
            `Qty: ${orderQuantity}`,
            `Fulfillment: ${fulfillmentLabel}`,
            orderBuyerName.trim() ? `Buyer: ${orderBuyerName.trim()}` : '',
            selectedOrderQuickNotes.length > 0
              ? `Tags: ${selectedOrderQuickNotes.join(', ')}`
              : '',
            orderNotes.trim() ? `Notes: ${orderNotes.trim()}` : '',
          ]
            .filter(Boolean)
            .join(' | ') || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_at: new Date().toISOString(),
      };

      const { data: insertedOrder, error } = await supabase
        .from('buyer_leads')
        .insert([orderPayload])
        .select('id')
        .maybeSingle();
      if (error) throw error;

      const createdOrderId = insertedOrder?.id ? String(insertedOrder.id) : undefined;

      try {
        await supabase
          .from('listings')
          .update({ texts_count: (listing.texts_count || 0) + 1 })
          .eq('id', listing.id);
      } catch {}

      setLocalBuyerOrderStatus(
        currentSeller?.id,
        String(listing.id),
        'pending',
        createdOrderId
      );

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      const sellerDisplayName = sanitizeDisplayName(targetSeller.full_name, 'the seller');
      const qtySummary = orderQuantity > 1 ? `${orderQuantity}× ` : '';
      const successSubtitle =
        orderFulfillment === 'pickup'
          ? `${qtySummary}Pickup order sent to ${sellerDisplayName}. They will contact you shortly.`
          : `${qtySummary}Delivery order sent to ${sellerDisplayName}. They will contact you shortly to confirm.`;

      if (targetSellerId) {
        const buyerLabel = orderBuyerName.trim() || orderBuyerPhone.trim();
        const priceLabel = totalPriceNum ? formatTzs(totalPriceNum) : '';
        void sendPushNotification({
          recipientSellerId: String(targetSellerId),
          actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
          type: 'order',
          channelId: 'orders',
          title: 'New Direct Order!',
          body: `${buyerLabel} ordered ${qtySummary}"${cleanListingTitle}"${priceLabel ? ` (${priceLabel})` : ''}.`,
          data: {
            route: 'notifications',
            orderId: createdOrderId,
            listingId: String(listing.id),
            listingTitle: cleanListingTitle,
            listingImage: thumbUri || null,
            actorAvatar: currentSeller?.avatar_url || null,
            buyerName: orderBuyerName.trim() || null,
            buyerPhone: orderBuyerPhone.trim() || null,
            priceTzs: totalPriceNum,
          },
        });
      }

      setOrderNotes('');
      setSelectedOrderQuickNotes([]);
      anim.stopAnimation();
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          onCloseRef.current();
          onOrderSuccess?.({ title: 'Order Sent', subtitle: successSubtitle });
        }
      });
    } catch (err: any) {
      Alert.alert(
        'Order Failed',
        err?.message || 'Could not place order. Please try again or call the seller directly.'
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  return (
    <View style={styles.root}>
      <Animated.View pointerEvents="none" style={[styles.backdrop, { opacity: anim }]} />

      <Animated.View
        {...edgeSwipeResponder.panHandlers}
        style={[
          styles.pageContainer,
          {
            transform: [
              {
                translateX: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [SCREEN_WIDTH, 0],
                }),
              },
            ],
          },
        ]}
      >
        <StatusBar style={colors.statusBar} />

        {/* Top Navigation Bar */}
        <View
          style={[
            styles.header,
            {
              paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48),
            },
          ]}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => handleClose()}
            disabled={isSubmittingOrder}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Checkout</Text>
          <View style={{ width: 40 }} />
        </View>

        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {/* 1. Product Header */}
            <View style={styles.productRow}>
              <Image
                source={{ uri: thumbUri }}
                style={styles.productImage}
                contentFit="cover"
              />
              <View style={styles.productInfo}>
                <Text style={styles.productTitle} numberOfLines={2}>
                  {sanitizeListingTitle(listing.title, 'Product Item')}
                </Text>
                <View style={styles.sellerRow}>
                  <Text style={styles.sellerName} numberOfLines={1}>
                    {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
                  </Text>
                  {Boolean(seller.is_verified) && (
                    <Image
                      source={require('../../assets/black-badge.png')}
                      style={styles.verifiedBadge}
                      contentFit="contain"
                      tintColor={colors.logoTint}
                    />
                  )}
                </View>
              </View>
            </View>

            {/* 2. Price & Quantity Stepper */}
            <View style={styles.priceQtyRow}>
              <Text style={styles.livePrice}>
                {orderTotalPriceNum > 0 ? formatTzs(orderTotalPriceNum) : 'Price on request'}
              </Text>

              <View style={styles.stepper}>
                <TouchableOpacity
                  style={[
                    styles.stepperBtn,
                    orderQuantity <= 1 && styles.stepperBtnDisabled,
                  ]}
                  onPress={() => handleAdjustQuantity(-1)}
                  disabled={orderQuantity <= 1 || isSubmittingOrder}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name="remove"
                    size={17}
                    color={orderQuantity <= 1 ? colors.textMuted : colors.textPrimary}
                  />
                </TouchableOpacity>
                <Text style={styles.stepperVal}>{orderQuantity}</Text>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => handleAdjustQuantity(1)}
                  disabled={orderQuantity >= 99 || isSubmittingOrder}
                  activeOpacity={0.75}
                >
                  <Ionicons name="add" size={17} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.divider} />

            {/* 3. Fulfillment */}
            <View style={styles.section}>
              <View style={styles.fulfillmentWrap}>
                <TouchableOpacity
                  style={[
                    styles.fulfillmentBtn,
                    orderFulfillment === 'pickup' && styles.fulfillmentBtnActive,
                  ]}
                  onPress={() => handleSelectFulfillment('pickup')}
                  disabled={isSubmittingOrder}
                  activeOpacity={0.85}
                >
                  <Ionicons
                    name="storefront-outline"
                    size={16}
                    color={
                      orderFulfillment === 'pickup'
                        ? colors.primaryText
                        : colors.textSecondary
                    }
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.fulfillmentText,
                      orderFulfillment === 'pickup' && styles.fulfillmentTextActive,
                    ]}
                  >
                    Pickup
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.fulfillmentBtn,
                    orderFulfillment === 'delivery' && styles.fulfillmentBtnActive,
                  ]}
                  onPress={() => handleSelectFulfillment('delivery')}
                  disabled={isSubmittingOrder}
                  activeOpacity={0.85}
                >
                  <Ionicons
                    name="bicycle-outline"
                    size={17}
                    color={
                      orderFulfillment === 'delivery'
                        ? colors.primaryText
                        : colors.textSecondary
                    }
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.fulfillmentText,
                      orderFulfillment === 'delivery' && styles.fulfillmentTextActive,
                    ]}
                  >
                    Delivery
                  </Text>
                </TouchableOpacity>
              </View>

              {orderFulfillment === 'pickup' ? (
                <View style={styles.pickupInfoRow}>
                  <Ionicons
                    name="location-outline"
                    size={16}
                    color={colors.textSecondary}
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.pickupInfoLabel} numberOfLines={1}>
                    Pickup area:{' '}
                    <Text style={styles.pickupInfoValue}>
                      {formatLocation(seller.location || listing.location)}
                    </Text>
                  </Text>
                </View>
              ) : (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.inputLabel}>Delivery address</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter delivery area or street (e.g. Kariakoo)"
                    placeholderTextColor={colors.textMuted}
                    value={orderLocation}
                    onChangeText={setOrderLocation}
                  />
                </View>
              )}
            </View>

            <View style={styles.divider} />

            {/* 4. Contact Details */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>CONTACT DETAILS</Text>
                {!isEditingOrderContact ? (
                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic();
                      setIsEditingOrderContact(true);
                    }}
                    disabled={isSubmittingOrder}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                  >
                    <Text style={styles.inlineAction}>Edit</Text>
                  </TouchableOpacity>
                ) : orderBuyerPhone.trim() ? (
                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic();
                      setIsEditingOrderContact(false);
                    }}
                    disabled={isSubmittingOrder}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                  >
                    <Text style={styles.inlineAction}>Done</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {!isEditingOrderContact ? (
                <View style={{ marginTop: 6 }}>
                  <Text style={styles.contactName} numberOfLines={1}>
                    {orderBuyerName.trim() || 'Buyer'}
                  </Text>
                  <Text style={styles.contactPhone} numberOfLines={1}>
                    {orderBuyerPhone.trim()}
                  </Text>
                </View>
              ) : (
                <View style={{ marginTop: 10, gap: 10 }}>
                  <View>
                    <Text style={styles.inputLabel}>Full name (optional)</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Juma Hamisi"
                      placeholderTextColor={colors.textMuted}
                      value={orderBuyerName}
                      onChangeText={setOrderBuyerName}
                      autoCapitalize="words"
                    />
                  </View>
                  <View>
                    <Text style={styles.inputLabel}>
                      Phone number <Text style={{ color: '#DC2626' }}>*</Text>
                    </Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. 0712 345 678"
                      placeholderTextColor={colors.textMuted}
                      value={orderBuyerPhone}
                      onChangeText={setOrderBuyerPhone}
                      keyboardType="phone-pad"
                    />
                  </View>
                </View>
              )}
            </View>

            <View style={styles.divider} />

            {/* 5. Note to Seller */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>NOTE TO SELLER (OPTIONAL)</Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.chipsRow}
              >
                {(orderFulfillment === 'pickup'
                  ? ORDER_PICKUP_QUICK_NOTES
                  : ORDER_DELIVERY_QUICK_NOTES
                ).map((chip) => {
                  const selected = selectedOrderQuickNotes.includes(chip);
                  return (
                    <TouchableOpacity
                      key={chip}
                      style={[styles.chip, selected && styles.chipSelected]}
                      onPress={() => handleToggleQuickNote(chip)}
                      disabled={isSubmittingOrder}
                      activeOpacity={0.78}
                    >
                      <Text
                        style={[styles.chipText, selected && styles.chipTextSelected]}
                      >
                        {chip}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TextInput
                style={styles.input}
                placeholder="Add a short note for the seller..."
                placeholderTextColor={colors.textMuted}
                value={orderNotes}
                onChangeText={setOrderNotes}
                maxLength={200}
              />
            </View>

            <View style={styles.divider} />

            {/* 6. Order Summary */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>ORDER SUMMARY</Text>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>
                  Item price ({orderQuantity} ×{' '}
                  {orderUnitPriceNum > 0 ? formatTzs(orderUnitPriceNum) : 'TBD'})
                </Text>
                <Text style={styles.summaryValue}>
                  {orderTotalPriceNum > 0
                    ? formatTzs(orderTotalPriceNum)
                    : 'Price on request'}
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Method</Text>
                <Text style={styles.summaryValue}>
                  {orderFulfillment === 'pickup' ? 'Pickup' : 'Delivery'}
                </Text>
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryTotalRow}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.totalValue}>
                  {orderTotalPriceNum > 0
                    ? formatTzs(orderTotalPriceNum)
                    : 'Price on request'}
                </Text>
              </View>
            </View>
          </ScrollView>

          {/* Sticky Bottom Confirm Button */}
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, 16) + 4 },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.confirmBtn,
                (!orderBuyerPhone.trim() || isSubmittingOrder) &&
                  styles.confirmBtnDisabled,
              ]}
              onPress={handleSubmitOrder}
              disabled={!orderBuyerPhone.trim() || isSubmittingOrder}
              activeOpacity={0.88}
            >
              {isSubmittingOrder ? (
                <>
                  <ActivityIndicator
                    color={colors.primaryText}
                    size="small"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.confirmText}>Sending...</Text>
                </>
              ) : (
                <Text style={styles.confirmText}>Confirm Order</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 420,
      elevation: 420,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.32)',
    },
    pageContainer: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 12,
      backgroundColor: colors.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    scrollContent: {
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 28,
    },
    productRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    productImage: {
      width: 96,
      height: 96,
      borderRadius: 14,
      backgroundColor: colors.surface,
    },
    productInfo: {
      flex: 1,
      marginLeft: 16,
      justifyContent: 'center',
    },
    productTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      lineHeight: 22,
    },
    sellerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 6,
    },
    sellerName: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 14,
      height: 14,
      marginLeft: 5,
    },
    priceQtyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 18,
      paddingVertical: 4,
    },
    livePrice: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.borderSubtle,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 22,
      paddingHorizontal: 4,
      paddingVertical: 4,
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
    stepperBtnDisabled: {
      opacity: 0.45,
    },
    stepperVal: {
      minWidth: 34,
      textAlign: 'center',
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: 18,
    },
    section: {
      width: '100%',
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    sectionLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      letterSpacing: 0.6,
    },
    inlineAction: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    fulfillmentWrap: {
      flexDirection: 'row',
      backgroundColor: colors.borderSubtle,
      borderRadius: 14,
      padding: 4,
      gap: 6,
    },
    fulfillmentBtn: {
      flex: 1,
      height: 42,
      borderRadius: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    fulfillmentBtnActive: {
      backgroundColor: colors.primaryBg,
    },
    fulfillmentText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    fulfillmentTextActive: {
      color: colors.primaryText,
    },
    pickupInfoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginTop: 12,
    },
    pickupInfoLabel: {
      flex: 1,
      fontSize: 13,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    pickupInfoValue: {
      fontWeight: '700',
      color: colors.textPrimary,
    },
    contactName: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    contactPhone: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 3,
    },
    inputLabel: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textSecondary,
      marginBottom: 6,
    },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 14,
      color: colors.textPrimary,
    },
    chipsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingTop: 10,
      paddingBottom: 12,
    },
    chip: {
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipSelected: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    chipText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    chipTextSelected: {
      color: colors.primaryText,
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10,
    },
    summaryLabel: {
      fontSize: 13.5,
      fontWeight: '500',
      color: colors.textSecondary,
      flexShrink: 1,
      marginRight: 12,
    },
    summaryValue: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    summaryDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginVertical: 12,
    },
    summaryTotalRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    totalLabel: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    totalValue: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    footer: {
      paddingHorizontal: 20,
      paddingTop: 12,
      backgroundColor: colors.bg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    confirmBtn: {
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.16,
      shadowRadius: 6,
      elevation: 4,
    },
    confirmBtnDisabled: {
      opacity: 0.45,
      shadowOpacity: 0,
      elevation: 0,
    },
    confirmText: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
