import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import { useVoiceCall, VoiceCallModalPortal } from '../../lib/calls/voiceCallContext';
import { useUserPresence } from '../../lib/presence/presenceContext';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { OnlineDot } from '../common/OnlineDot';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const GOOD_THINGS_TO_ASK = [
  'Is the item still available today?',
  'What is the exact pickup spot or delivery fee?',
  'Is it brand new, used, or with warranty?',
  'What is the final price?',
] as const;

const PROFILE_GOOD_THINGS_TO_ASK = [
  'What items do you currently have in stock?',
  'Where is your shop or pickup location?',
  'Do you offer delivery and what is the fee?',
  'What are your opening hours?',
] as const;

const ORDER_VERIFY_THINGS_TO_CONFIRM = [
  'Confirm the buyer still wants the order',
  'Agree on pickup time or delivery address',
  'Confirm quantity and final total',
  'Confirm payment on pickup or delivery',
] as const;

interface CallOptionsSheetProps {
  visible: boolean;
  seller: any;
  listing?: any;
  role?: 'seller' | 'buyer';
  headerTitle?: string;
  itemEyebrow?: string;
  onClose: () => void;
  onCallInApp: () => void;
  onCallPhone: () => void;
}

const formatPriceLabel = (raw: any): string | null => {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return `${raw.toLocaleString()} TZS`;
  }
  const parsed = parseInt(String(raw ?? '').replace(/[^0-9]/g, ''), 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return `${parsed.toLocaleString()} TZS`;
  }
  return null;
};

const formatSellerLocation = (loc: string | null | undefined): string | null => {
  if (!loc) return null;
  const parts = String(loc)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts.length > 2 ? parts.slice(0, 2).join(', ') : parts.join(', ');
};

/**
 * Screen 1 — Full-page right-to-left Call Seller screen matching Checkout's
 * push navigation, left-edge swipe-back, and spacious layout.
 */
export const CallOptionsSheet: React.FC<CallOptionsSheetProps> = ({
  visible,
  seller,
  listing,
  role = 'seller',
  headerTitle,
  itemEyebrow,
  onClose,
  onCallInApp,
  onCallPhone,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { activeCall } = useVoiceCall();
  const targetPresence = useUserPresence(
    visible && seller?.id ? String(seller.id) : null,
    {
      lastSeenAt: seller?.last_seen_at,
      showOnlineStatus: seller?.show_online_status,
    }
  );
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;

  const [isMounted, setIsMounted] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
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
  }, [visible, anim, isMounted]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeCallRef.current) {
        return false;
      }
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        anim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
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

  if (!isMounted) return null;

  const sellerName = sanitizeDisplayName(seller?.full_name, 'Nia Seller');
  const sellerAvatar = seller?.avatar_url || null;
  const sellerPhone = String(seller?.phone || seller?.whatsapp_phone || '').trim();
  const isVerified = Boolean(seller?.is_verified);
  const sellerLocation = formatSellerLocation(seller?.location || listing?.location);

  const listingThumb =
    listing?.thumbnail_url ||
    (Array.isArray(listing?.images) && listing.images[0]
      ? listing.images[0]
      : listing?.image_url) ||
    null;
  const listingPrice = formatPriceLabel(listing?.price_tzs ?? listing?.price);
  const resolvedHeaderTitle =
    headerTitle || (role === 'buyer' ? 'Call Buyer' : 'Call Seller');
  const resolvedItemEyebrow =
    itemEyebrow || (role === 'buyer' ? 'VERIFYING ORDER' : 'CALLING ABOUT');
  const tipsSectionTitle =
    role === 'buyer' ? 'GOOD THINGS TO CONFIRM' : 'GOOD THINGS TO ASK';
  const tipsToAsk =
    role === 'buyer'
      ? ORDER_VERIFY_THINGS_TO_CONFIRM
      : listing?.title
      ? GOOD_THINGS_TO_ASK
      : PROFILE_GOOD_THINGS_TO_ASK;
  const canCallInApp = Boolean(seller?.id) && !activeCall;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, { opacity: anim }]}
      />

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
              paddingTop: Math.max(
                insets.top,
                Platform.OS === 'android' ? 36 : 48
              ),
            },
          ]}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onClose();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="chevron-back"
              size={26}
              color={colors.textPrimary}
            />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{resolvedHeaderTitle}</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Full-Page Body */}
        <View style={styles.body}>
          <ScrollView
            style={{ flex: 1, width: '100%' }}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {/* Upper Centered Seller Hero & Item Card */}
            <View style={styles.heroSection}>
              <View style={styles.avatarWrap}>
                {sellerAvatar ? (
                  <Image
                    source={{ uri: sellerAvatar }}
                    style={styles.avatar}
                    contentFit="cover"
                  />
                ) : (
                  <DefaultUserAvatar size={96} />
                )}
                {targetPresence.isOnline && (
                  <OnlineDot size={17} borderColor={colors.bg} borderWidth={2.5} />
                )}
              </View>

              <View style={styles.nameRow}>
                <Text style={styles.sellerName} numberOfLines={1}>
                  {sellerName}
                </Text>
                {isVerified && (
                  <Image
                    source={require('../../assets/black-badge.png')}
                    style={styles.verifiedBadge}
                    contentFit="contain"
                    tintColor={colors.logoTint}
                  />
                )}
              </View>

              {Boolean(targetPresence.label) && (
                <View style={styles.presenceRow}>
                  {targetPresence.isOnline && <View style={styles.presenceDot} />}
                  <Text
                    style={[
                      styles.presenceText,
                      targetPresence.isOnline && { color: colors.success, fontWeight: '700' },
                    ]}
                  >
                    {targetPresence.label}
                  </Text>
                </View>
              )}

              {Boolean(sellerLocation) && (
                <View style={styles.locationRow}>
                  <Ionicons
                    name="location-outline"
                    size={14}
                    color={colors.textSecondary}
                    style={{ marginRight: 5 }}
                  />
                  <Text style={styles.locationText} numberOfLines={1}>
                    {sellerLocation}
                  </Text>
                </View>
              )}

              {Boolean(listing?.title) && (
                <View style={styles.itemCard}>
                  {Boolean(listingThumb) && (
                    <Image
                      source={{ uri: listingThumb }}
                      style={styles.itemThumb}
                      contentFit="cover"
                    />
                  )}
                  <View style={styles.itemMeta}>
                    <Text style={styles.itemEyebrow}>{resolvedItemEyebrow}</Text>
                    <Text style={styles.itemTitle} numberOfLines={1}>
                      {listing.title}
                    </Text>
                    {Boolean(listingPrice) && (
                      <Text style={styles.itemPrice} numberOfLines={1}>
                        {listingPrice}
                      </Text>
                    )}
                  </View>
                </View>
              )}
            </View>

            {/* Middle Section */}
            <View style={styles.tipsSection}>
              <Text style={styles.tipsSectionTitle}>{tipsSectionTitle}</Text>
              <View style={styles.tipsList}>
                {tipsToAsk.map((tip) => (
                  <View key={tip} style={styles.tipRow}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={16}
                      color={colors.textMuted}
                      style={{ marginRight: 10, marginTop: 1 }}
                    />
                    <Text style={styles.tipText}>{tip}</Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>

          {/* Lower Thumb-Zone Call Buttons & Quiet Explainer */}
          <View
            style={[
              styles.bottomActions,
              { paddingBottom: Math.max(insets.bottom, 20) + 6 },
            ]}
          >
            {/* Option 1: Call using Nia */}
            <TouchableOpacity
              style={[
                styles.callOptionBtn,
                !canCallInApp && styles.callOptionBtnDisabled,
              ]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onCallInApp();
              }}
              disabled={!canCallInApp}
              activeOpacity={0.82}
            >
              <Ionicons
                name="mic-outline"
                size={20}
                color={colors.secondaryText}
                style={{ marginRight: 10 }}
              />
              <Text style={styles.callOptionText}>Call using Nia</Text>
            </TouchableOpacity>

            {/* Option 2: Call using phone */}
            <TouchableOpacity
              style={[
                styles.callOptionBtn,
                styles.callOptionBtnSecond,
                !sellerPhone && styles.callOptionBtnDisabled,
              ]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onCallPhone();
              }}
              disabled={!sellerPhone}
              activeOpacity={0.82}
            >
              <Ionicons
                name="call-outline"
                size={19}
                color={colors.secondaryText}
                style={{ marginRight: 10 }}
              />
              <Text style={styles.callOptionText}>Call using phone</Text>
            </TouchableOpacity>

            <Text style={styles.explainerText}>
              Call using Nia is free and uses internet.
            </Text>
          </View>
        </View>
      </Animated.View>

      <VoiceCallModalPortal zIndex={600} />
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
      zIndex: 325,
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
    body: {
      flex: 1,
      justifyContent: 'space-between',
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: 22,
      paddingTop: 28,
      paddingBottom: 12,
    },
    heroSection: {
      width: '100%',
      alignItems: 'center',
    },
    avatarWrap: {
      position: 'relative',
      width: 96,
      height: 96,
    },
    avatar: {
      width: 96,
      height: 96,
      borderRadius: 48,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    presenceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      marginTop: 5,
    },
    presenceDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: '#22C55E',
    },
    presenceText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 14,
      maxWidth: '88%',
    },
    sellerName: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 17,
      height: 17,
      marginLeft: 6,
    },
    locationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 6,
      maxWidth: '88%',
    },
    locationText: {
      fontSize: 13.5,
      fontWeight: '500',
      color: colors.textSecondary,
      flexShrink: 1,
    },
    itemCard: {
      flexDirection: 'row',
      alignItems: 'center',
      width: '100%',
      marginTop: 24,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      borderRadius: 16,
      padding: 12,
    },
    itemThumb: {
      width: 54,
      height: 54,
      borderRadius: 11,
      backgroundColor: colors.borderSubtle,
    },
    itemMeta: {
      flex: 1,
      marginLeft: 12,
    },
    itemEyebrow: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.textMuted,
      letterSpacing: 0.6,
    },
    itemTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 2,
    },
    itemPrice: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textSecondary,
      marginTop: 2,
    },
    tipsSection: {
      width: '100%',
      marginTop: 30,
    },
    tipsSectionTitle: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      letterSpacing: 0.6,
      marginBottom: 12,
    },
    tipsList: {
      gap: 11,
    },
    tipRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    tipText: {
      flex: 1,
      fontSize: 14,
      fontWeight: '500',
      color: colors.textSecondary,
      lineHeight: 19,
    },
    bottomActions: {
      width: '100%',
      paddingHorizontal: 22,
      paddingTop: 12,
    },
    callOptionBtn: {
      width: '100%',
      height: 54,
      borderRadius: 27,
      backgroundColor: colors.secondaryBg,
      borderWidth: 1.5,
      borderColor: colors.outlineStroke,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    callOptionBtnSecond: {
      marginTop: 12,
    },
    callOptionBtnDisabled: {
      opacity: 0.45,
    },
    callOptionText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.secondaryText,
    },
    explainerText: {
      marginTop: 14,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
      textAlign: 'center',
    },
  });
