import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  SellerProfile,
  SupabaseLocationItem,
  COIN_EXCHANGE_CONFIG,
} from '../../../../types/marketplace';
import { supabase } from '../../../../lib/core/supabase';
import {
  uploadVerificationSelfie,
  spendCoinsForVerification,
} from '../../../../lib/commerce/walletService';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';
import { sendPushNotification } from '../../../../lib/notifications/pushService';

interface VerificationViewProps {
  currentSeller: SellerProfile | null;
  onSellerUpdated?: (updated: any) => void;
  flowStep: number | null;
  onFlowStepChange: (step: number | null) => void;
  onRequestScrollUp?: (offset?: number) => void;
  coinsBalance?: number;
  onDeductCoins?: (amount: number) => void;
  onOpenRecharge?: () => void;
}

const NIA_COIN_SVG = require('../../../../assets/coin.svg');

const NiaCoinIcon: React.FC<{ size?: number; style?: any }> = ({ size = 20, style }) => (
  <Image
    source={NIA_COIN_SVG}
    style={[{ width: size, height: size }, style]}
    contentFit="contain"
    cachePolicy="memory-disk"
    transition={0}
  />
);

export interface VerificationDuration {
  id: string;
  label: string;
  coins: number;
  coinsFormatted: string;
  tzsFormatted: string;
  badge?: string;
}

export const VERIFICATION_DURATIONS: VerificationDuration[] = [
  {
    id: '6_months',
    label: '6 Months',
    coins: 1500,
    coinsFormatted: '1,500',
    tzsFormatted: '15,000 TZS',
  },
  {
    id: '12_months',
    label: '1 Year',
    coins: 3000,
    coinsFormatted: '3,000',
    tzsFormatted: '30,000 TZS',
    badge: 'BEST VALUE',
  },
];

function formatNidaDisplay(digits: string): string {
  const clean = (digits || '').replace(/\D/g, '').slice(0, 20);
  const parts: string[] = [];
  if (clean.length > 0) parts.push(clean.slice(0, 8));
  if (clean.length > 8) parts.push(clean.slice(8, 13));
  if (clean.length > 13) parts.push(clean.slice(13, 18));
  if (clean.length > 18) parts.push(clean.slice(18, 20));
  return parts.join('-');
}

// ---------------------------------------------------------------------------
// TANZANIAN VALIDATION UTILITIES (Ported from Nia Web)
// ---------------------------------------------------------------------------
export function validateFullName(raw: string): { valid: boolean; error?: string; cleanName: string } {
  const clean = (raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) {
    return { valid: false, error: 'Please enter your Full Legal Name.', cleanName: '' };
  }
  if (!/^[a-zA-Z\u00C0-\u024F\s\.\'\-]+$/.test(clean)) {
    return { valid: false, error: 'Full name can only contain letters and spaces.', cleanName: clean };
  }
  const parts = clean.split(' ').filter((p) => p.length > 0);
  if (parts.length < 2) {
    return {
      valid: false,
      error: 'Please enter your full legal name.',
      cleanName: clean,
    };
  }
  for (const part of parts) {
    if (part.replace(/[\.\'\-]/g, '').length < 2) {
      return {
        valid: false,
        error: `Name part "${part}" is too short. Each name must have at least 2 letters.`,
        cleanName: clean,
      };
    }
  }
  return { valid: true, cleanName: clean };
}
export const validateThreePartFullName = validateFullName;

export function validateNidaNumber(raw: string): {
  valid: boolean;
  error?: string;
  cleanDigits: string;
} {
  const digits = (raw || '').replace(/\D/g, '');

  if (digits.length !== 20) {
    return {
      valid: false,
      error: 'NIDA number must be exactly 20 digits.',
      cleanDigits: digits.slice(0, 20),
    };
  }

  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));

  if (year < 1920 || year > 2008) {
    return {
      valid: false,
      error: 'Invalid birth year in NIDA. Must be an adult birth year (1920-2008).',
      cleanDigits: digits,
    };
  }
  if (month < 1 || month > 12) {
    return {
      valid: false,
      error: 'Invalid birth month in NIDA.',
      cleanDigits: digits,
    };
  }
  if (day < 1 || day > 31) {
    return {
      valid: false,
      error: 'Invalid birth day in NIDA.',
      cleanDigits: digits,
    };
  }

  return { valid: true, cleanDigits: digits };
}

export function validateTzMobileNumber(raw: string): {
  valid: boolean;
  error?: string;
  clean10: string;
  e164: string;
  operator: string | null;
} {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('255') && digits.length === 12) {
    digits = '0' + digits.slice(3);
  } else if (!digits.startsWith('0') && digits.length === 9) {
    digits = '0' + digits;
  }

  if (digits.length !== 10) {
    return {
      valid: false,
      error: 'Mobile number must be exactly 10 digits (e.g., 07XXXXXXXX or 06XXXXXXXX).',
      clean10: digits,
      e164: '+255' + digits.slice(1),
      operator: null,
    };
  }

  const prefix = digits.slice(0, 3);
  let operator: string | null = null;
  if (['074', '075', '076'].includes(prefix)) {
    operator = 'Vodacom M-Pesa';
  } else if (['071', '065', '067', '077'].includes(prefix)) {
    operator = 'Tigo Pesa';
  } else if (['068', '069', '078', '079'].includes(prefix)) {
    operator = 'Airtel Money';
  } else if (['061', '062'].includes(prefix)) {
    operator = 'Halopesa';
  } else {
    return {
      valid: false,
      error: `Prefix "${prefix}" is not a recognized Tanzanian mobile money provider.`,
      clean10: digits,
      e164: '+255' + digits.slice(1),
      operator: null,
    };
  }

  return {
    valid: true,
    clean10: digits,
    e164: '+255' + digits.slice(1),
    operator,
  };
}

export const VerificationView: React.FC<VerificationViewProps> = ({
  currentSeller,
  onSellerUpdated,
  flowStep,
  onFlowStepChange,
  onRequestScrollUp,
  coinsBalance = 0,
  onDeductCoins,
  onOpenRecharge,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  // Flow State
  const [isPendingReview, setIsPendingReview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  // Form Fields
  const [fullName, setFullName] = useState(currentSeller?.full_name || '');
  const [phoneNumber, setPhoneNumber] = useState(currentSeller?.phone || '');
  const [location, setLocation] = useState(currentSeller?.location || '');
  const [locationSuggestions, setLocationSuggestions] = useState<SupabaseLocationItem[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [nidaNumber, setNidaNumber] = useState(currentSeller?.nida_number || '');
  const [proofPhotoUri, setProofPhotoUri] = useState<string | null>(null);
  const [selectedDuration, setSelectedDuration] = useState<VerificationDuration>(VERIFICATION_DURATIONS[0]);
  const [balanceAfterPayment, setBalanceAfterPayment] = useState<number>(coinsBalance);

  // Sync live pending verification status from Supabase sellers record
  useEffect(() => {
    const dbStatus = (currentSeller as any)?.verification_status;
    if (currentSeller?.is_verified || dbStatus === 'verified') {
      setIsPendingReview(false);
    } else if (dbStatus === 'pending') {
      setIsPendingReview(true);
    } else {
      setIsPendingReview(false);
    }
  }, [currentSeller?.id, currentSeller?.is_verified, (currentSeller as any)?.verification_status]);

  // Live Per-Field Validation for Step 1 (Selfie Proof is REQUIRED)
  const nameValidation = useMemo(() => validateFullName(fullName), [fullName]);
  const phoneFieldValidation = useMemo(() => validateTzMobileNumber(phoneNumber), [phoneNumber]);
  const locationValid = location.trim().length >= 2;
  const nidaValidation = useMemo(() => validateNidaNumber(nidaNumber), [nidaNumber]);
  const selfieValid = Boolean(proofPhotoUri);

  const isStep1Valid = useMemo(() => {
    return (
      nameValidation.valid &&
      phoneFieldValidation.valid &&
      locationValid &&
      nidaValidation.valid &&
      selfieValid
    );
  }, [nameValidation.valid, phoneFieldValidation.valid, locationValid, nidaValidation.valid, selfieValid]);

  const hasEnoughCoins = coinsBalance >= selectedDuration.coins;
  const deficitCoins = Math.max(0, selectedDuration.coins - coinsBalance);

  // Format NIDA as user types (stores clean 20 digits)
  const handleNidaChange = (text: string) => {
    const digits = text.replace(/\D/g, '');
    if (digits.length > 20) return;
    setNidaNumber(digits);
    setVerificationError(null);
  };

  // Verified Hub Autocomplete for Location
  const handleLocationInputChange = async (text: string) => {
    setLocation(text);
    setVerificationError(null);
    if (!text.trim() || text.trim().length < 2) {
      setLocationSuggestions([]);
      return;
    }
    setIsSearchingLocation(true);
    try {
      const { data } = await supabase
        .from('locations')
        .select('id, name, ward, district, region, is_popular_hub')
        .or(`name.ilike.%${text.trim()}%,ward.ilike.%${text.trim()}%,district.ilike.%${text.trim()}%`)
        .limit(5);
      if (data) setLocationSuggestions(data);
    } catch {
      setLocationSuggestions([]);
    } finally {
      setIsSearchingLocation(false);
    }
  };

  const handleSelectLocationSuggestion = (loc: SupabaseLocationItem) => {
    triggerHaptic();
    const secondDetail =
      loc.ward && loc.ward.toLowerCase() !== loc.name.toLowerCase()
        ? loc.ward
        : loc.district || loc.region || '';
    const formatted = secondDetail ? `${loc.name}, ${secondDetail}` : loc.name;
    setLocation(formatted);
    setLocationSuggestions([]);
  };

  // Mandatory Selfie Verification Proof Picker
  const handlePickProofPhoto = () => {
    triggerHaptic();
    Alert.alert('Verification Selfie Proof', 'Take a clear selfie (or pick one from your gallery) for identity verification:', [
      {
        text: 'Take Selfie (Camera)',
        onPress: async () => {
          try {
            const { status } = await ImagePicker.requestCameraPermissionsAsync();
            if (status !== 'granted') {
              Alert.alert('Permission Required', 'Camera access is needed to take your verification selfie.');
              return;
            }
            const res = await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              cameraType: ImagePicker.CameraType.front,
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.8,
            });
            if (!res.canceled && res.assets?.[0]?.uri) {
              setProofPhotoUri(res.assets[0].uri);
              setVerificationError(null);
            }
          } catch {}
        },
      },
      {
        text: 'Choose from Gallery',
        onPress: async () => {
          try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
              Alert.alert('Permission Required', 'Photo library access is needed to pick your verification selfie.');
              return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.8,
            });
            if (!res.canceled && res.assets?.[0]?.uri) {
              setProofPhotoUri(res.assets[0].uri);
              setVerificationError(null);
            }
          } catch {}
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const maskNida = (raw?: string | null) => {
    if (!raw) return '1994•••••••••••••21';
    const cleaned = raw.replace(/\D/g, '');
    if (cleaned.length <= 6) return cleaned;
    return `${cleaned.slice(0, 4)}••••••••••••${cleaned.slice(-3)}`;
  };

  // Submit Verification Application via Live Supabase Storage + Atomic Coin Deduction RPC
  const handleSubmitPayment = async () => {
    if (!hasEnoughCoins) {
      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      onOpenRecharge?.();
      return;
    }

    if (!currentSeller?.id) {
      setVerificationError('Please sign in to submit verification.');
      return;
    }

    if (!proofPhotoUri) {
      setVerificationError('A clear selfie photo is required before submitting verification.');
      onFlowStepChange(1);
      return;
    }

    try {
      setIsSubmitting(true);
      setVerificationError(null);
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

      // 1. Upload mandatory selfie to NIA-ASSETS/seller_profiles/seller-verification-proof/
      const uploadRes = await uploadVerificationSelfie(currentSeller.id, proofPhotoUri);
      if (!uploadRes.ok || !uploadRes.publicUrl) {
        setVerificationError(uploadRes.error || 'Could not upload your verification selfie. Please try again.');
        return;
      }

      // 2. Atomically deduct Nia Coins & save verification application in Supabase
      const cleanNida = nidaNumber.trim();
      const rpcRes = await spendCoinsForVerification({
        sellerId: currentSeller.id,
        coins: selectedDuration.coins,
        duration: selectedDuration.id,
        fullName: fullName.trim(),
        phone: phoneNumber.trim(),
        nidaNumber: cleanNida,
        location: location.trim(),
        selfieUrl: uploadRes.publicUrl,
        autoApprove: false,
      });

      if (!rpcRes.ok) {
        setVerificationError(rpcRes.error || 'Verification payment could not be completed.');
        return;
      }

      const remaining =
        typeof rpcRes.newBalance === 'number'
          ? rpcRes.newBalance
          : Math.max(0, coinsBalance - selectedDuration.coins);
      setBalanceAfterPayment(remaining);
      setIsPendingReview(rpcRes.verificationStatus === 'pending');

      // Refresh live wallet balance & ledger across app
      onDeductCoins?.(selectedDuration.coins);

      const isNowVerified = rpcRes.verificationStatus === 'verified';
      void sendPushNotification({
        recipientSellerId: String(currentSeller.id),
        allowSelf: true,
        type: 'verification',
        channelId: 'default',
        title: isNowVerified ? 'Store Verified!' : 'Verification Submitted',
        body: isNowVerified
          ? 'Your official NIA verified badge is now active across the marketplace.'
          : 'We received your seller verification request and are reviewing it.',
        data: { route: 'notifications' },
      });

      if (onSellerUpdated) {
        onSellerUpdated({
          full_name: fullName.trim(),
          phone: phoneNumber.trim(),
          nida_number: cleanNida,
          location: location.trim(),
          coins_balance: remaining,
          verification_duration: selectedDuration.id,
          verification_status: rpcRes.verificationStatus || 'pending',
          verification_payment_ref: rpcRes.paymentRef,
          verification_selfie_url: uploadRes.publicUrl,
          verification_expires_at: rpcRes.expiresAt,
        });
      }

      // Move to Step 3 (Confirmation Receipt screen)
      onFlowStepChange(3);
    } catch (err: any) {
      setVerificationError(err?.message || 'Verification submission failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // =============================================================
  // 1. STATE: ALREADY VERIFIED (Black Badge Active)
  // =============================================================
  if (currentSeller?.is_verified) {
    return (
      <View style={styles.container}>
        <View style={styles.verifiedHeroCard}>
          <View style={styles.verifiedBadgeCircle}>
            <Image
              source={require('../../../../assets/black-badge.png')}
              style={styles.verifiedHeroBadgeImg}
              contentFit="contain"
              tintColor={colors.logoTint}
            />
          </View>
          <Text style={styles.verifiedHeroTitle}>Official Verified Merchant</Text>
          <Text style={styles.verifiedHeroSub}>
            Your store is authenticated with Nia Trust & Safety. Buyers can transact with 100% confidence.
          </Text>
          <View style={styles.verifiedActiveChip}>
            <Ionicons name="checkmark-circle" size={15} color="#16A34A" style={{ marginRight: 5 }} />
            <Text style={styles.verifiedActiveChipText}>Badge Active</Text>
          </View>
        </View>

        {/* Verified Credentials Checklist */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>Verified Credentials</Text>

          <View style={styles.credentialRow}>
            <View style={styles.credentialIconBox}>
              <Ionicons name="card-outline" size={18} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialLabel}>National Identity (NIDA)</Text>
              <Text style={styles.credentialValue}>{maskNida(currentSeller?.nida_number)}</Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          </View>

          <View style={styles.credentialDivider} />

          <View style={styles.credentialRow}>
            <View style={styles.credentialIconBox}>
              <Ionicons name="call-outline" size={18} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialLabel}>Verified Mobile Phone</Text>
              <Text style={styles.credentialValue}>{currentSeller?.phone || '+255 ••• ••• •••'}</Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          </View>

          <View style={styles.credentialDivider} />

          <View style={styles.credentialRow}>
            <View style={styles.credentialIconBox}>
              <Ionicons name="location-outline" size={18} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialLabel}>Commercial Hub</Text>
              <Text style={styles.credentialValue}>
                {currentSeller?.location || 'Dar es Salaam, Tanzania'}
              </Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          </View>

          <View style={styles.credentialDivider} />

          <View style={styles.credentialRow}>
            <View style={styles.credentialIconBox}>
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialLabel}>Anti-Scam Guarantee</Text>
              <Text style={styles.credentialValue}>Protected by Nia Fraud Shield</Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          </View>

          <View style={styles.credentialDivider} />

          <View style={styles.credentialRow}>
            <View style={styles.credentialIconBox}>
              <Ionicons name="calendar-outline" size={18} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialLabel}>Plan & Renewal</Text>
              <Text style={styles.credentialValue}>
                Active · {(currentSeller as any)?.verification_duration?.replace('_', ' ') || '12 months'}
              </Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          </View>
        </View>

        {/* Benefits Active Recap (Unified Monochrome Style) */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>Your Merchant Perks</Text>

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="ribbon-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>Official Black Badge</Text>
              <Text style={styles.benefitDesc}>Displayed automatically on all feed cards and your profile.</Text>
            </View>
          </View>

          <View style={styles.benefitDivider} />

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="trending-up-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>3x Higher Conversion</Text>
              <Text style={styles.benefitDesc}>Verified merchants receive up to 300% more direct calls and WhatsApp inquiries.</Text>
            </View>
          </View>

          <View style={styles.benefitDivider} />

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="search-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>AI Recommendation Priority</Text>
              <Text style={styles.benefitDesc}>Nia AI and buyer search models surface your items first.</Text>
            </View>
          </View>
        </View>
      </View>
    );
  }

  // =============================================================
  // 2. STATE: APPLICATION UNDER REVIEW (Pending)
  // =============================================================
  if (isPendingReview && flowStep === null) {
    return (
      <View style={styles.container}>
        <View style={styles.pendingCard}>
          <View style={styles.pendingIconWrap}>
            <Ionicons name="time-outline" size={36} color="#D97706" />
          </View>
          <Text style={styles.pendingTitle}>Application Under Review</Text>
          <Text style={styles.pendingSub}>
            Our Trust & Safety team is reviewing your NIDA credentials and commercial hub details.
          </Text>
          <View style={styles.pendingTimeBadge}>
            <Ionicons name="hourglass-outline" size={14} color="#B45309" style={{ marginRight: 4 }} />
            <Text style={styles.pendingTimeText}>Usually processed within 2–24 hours</Text>
          </View>
        </View>

        {/* Submitted Summary */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>Submitted Information</Text>

          <View style={styles.submittedInfoRow}>
            <Text style={styles.submittedLabel}>Full Name</Text>
            <Text style={styles.submittedValue}>{currentSeller?.full_name || fullName || 'Nia Seller'}</Text>
          </View>

          <View style={styles.submittedInfoRow}>
            <Text style={styles.submittedLabel}>NIDA Number</Text>
            <Text style={styles.submittedValue}>{maskNida(currentSeller?.nida_number || nidaNumber)}</Text>
          </View>

          <View style={styles.submittedInfoRow}>
            <Text style={styles.submittedLabel}>Location</Text>
            <Text style={styles.submittedValue}>{currentSeller?.location || location || 'Dar es Salaam'}</Text>
          </View>

          <View style={styles.submittedInfoRow}>
            <Text style={styles.submittedLabel}>Status</Text>
            <Text style={[styles.submittedValue, { color: '#D97706', fontWeight: '800' }]}>
              PENDING REVIEW
            </Text>
          </View>
        </View>

        {/* Update or Resubmit Option */}
        <TouchableOpacity
          style={styles.reapplyOutlineBtn}
          onPress={() => {
            triggerHaptic();
            setIsPendingReview(false);
            onFlowStepChange(1);
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="create-outline" size={17} color={colors.textPrimary} style={{ marginRight: 6 }} />
          <Text style={styles.reapplyOutlineBtnText}>Update or Resubmit Details</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // =============================================================
  // 3. STATE: DEDICATED 2-STEP APPLICATION FLOW
  // =============================================================
  if (flowStep !== null) {
    return (
      <View style={styles.container}>
        {/* STEP 1: PERSONAL IDENTITY + VERIFIED HUB + OPTIONAL PROOF PHOTO */}
        {flowStep === 1 && (
          <View style={styles.card}>
            <Text style={styles.sectionHeading}>Personal Identity</Text>
            <Text style={styles.sectionSub}>
              Enter your official details as registered on your National ID (NIDA).
            </Text>

            {/* 1. Legal Full Name */}
            <View style={styles.inputGroup}>
              <View style={styles.labelWithBadgeRow}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Legal Full Name *</Text>
                {nameValidation.valid && (
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                )}
              </View>
              <TextInput
                style={[
                  styles.textInput,
                  fullName.length > 0 && !nameValidation.valid && styles.textInputError,
                ]}
                placeholder="e.g. Juma Kassim Ally"
                placeholderTextColor="#94A3B8"
                value={fullName}
                onChangeText={(t) => {
                  setFullName(t);
                  setVerificationError(null);
                }}
                autoCapitalize="words"
              />
              {fullName.length > 0 && !nameValidation.valid && (
                <Text style={styles.inlineErrorHint}>{nameValidation.error}</Text>
              )}
            </View>

            {/* 2. Phone Number */}
            <View style={styles.inputGroup}>
              <View style={styles.labelWithBadgeRow}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Phone Number *</Text>
                {phoneFieldValidation.valid ? (
                  <View style={styles.validInlineRow}>
                    {phoneFieldValidation.operator && (
                      <Text style={styles.operatorMiniText}>{phoneFieldValidation.operator}</Text>
                    )}
                    <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                  </View>
                ) : null}
              </View>
              <TextInput
                style={[
                  styles.textInput,
                  phoneNumber.length > 0 && !phoneFieldValidation.valid && styles.textInputError,
                ]}
                placeholder="07XXXXXXXX"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={phoneNumber}
                onChangeText={(t) => {
                  setPhoneNumber(t);
                  setVerificationError(null);
                }}
                maxLength={12}
              />
              {phoneNumber.length > 0 && !phoneFieldValidation.valid && (
                <Text style={styles.inlineErrorHint}>{phoneFieldValidation.error}</Text>
              )}
            </View>

            {/* 3. Verified Hub Location Autocomplete */}
            <View style={styles.inputGroup}>
              <View style={styles.labelWithBadgeRow}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Commercial Hub / Location *</Text>
                {locationValid && (
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                )}
              </View>
              <View style={styles.locationInputWrap}>
                <Ionicons name="location-outline" size={17} color="#64748B" style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.locationTextInput}
                  placeholder="Search verified hub (e.g. Kariakoo, Sinza)"
                  placeholderTextColor="#94A3B8"
                  value={location}
                  onChangeText={handleLocationInputChange}
                />
                {isSearchingLocation ? (
                  <ActivityIndicator size="small" color="#64748B" />
                ) : location.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => {
                      setLocation('');
                      setLocationSuggestions([]);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close-circle" size={17} color="#94A3B8" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {locationSuggestions.length > 0 && (
                <View style={styles.locationSuggestionsBox}>
                  {locationSuggestions.map((loc) => {
                    const secondDetail =
                      loc.ward && loc.ward.toLowerCase() !== loc.name.toLowerCase()
                        ? loc.ward
                        : loc.district || loc.region || '';
                    const formatted = secondDetail ? `${loc.name}, ${secondDetail}` : loc.name;
                    return (
                      <TouchableOpacity
                        key={loc.id}
                        style={styles.locationSuggestionRow}
                        onPress={() => handleSelectLocationSuggestion(loc)}
                        activeOpacity={0.75}
                      >
                        <Ionicons name="location-sharp" size={14} color="#0F172A" style={{ marginRight: 8 }} />
                        <Text style={styles.locationSuggestionText} numberOfLines={1}>
                          {formatted}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* 4. NIDA Number Input (Formatted 20 Digits) */}
            <View style={styles.inputGroup}>
              <View style={styles.labelWithBadgeRow}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>NIDA Number (20 Digits) *</Text>
                {nidaValidation.valid && (
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                )}
              </View>
              <TextInput
                style={[
                  styles.textInput,
                  { letterSpacing: 1.2, fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' },
                  nidaNumber.length > 0 && !nidaValidation.valid && styles.textInputError,
                ]}
                placeholder="19940102-14111-00001-21"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                value={formatNidaDisplay(nidaNumber)}
                onChangeText={handleNidaChange}
                maxLength={23}
              />
              {nidaNumber.length > 0 && !nidaValidation.valid ? (
                <Text style={styles.inlineErrorHint}>
                  {nidaNumber.length}/20 digits · {nidaValidation.error}
                </Text>
              ) : (
                <Text style={styles.inputHelperText}>
                  {nidaNumber.length}/20 digits entered
                </Text>
              )}
            </View>

            {/* 5. Mandatory Selfie Verification Proof */}
            <View style={styles.inputGroup}>
              <View style={styles.labelWithBadgeRow}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Live Selfie Proof *</Text>
                {selfieValid && (
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                )}
              </View>
              {proofPhotoUri ? (
                <View style={styles.proofPreviewRow}>
                  <Image source={{ uri: proofPhotoUri }} style={styles.proofPreviewImg} contentFit="cover" />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.proofPreviewTitle}>Verification selfie attached</Text>
                    <Text style={styles.proofPreviewSub}>Ready for Trust & Safety review</Text>
                    <View style={styles.proofActionLinks}>
                      <TouchableOpacity onPress={handlePickProofPhoto}>
                        <Text style={styles.proofLinkChange}>Retake / Change</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          triggerHaptic();
                          setProofPhotoUri(null);
                        }}
                      >
                        <Text style={styles.proofLinkRemove}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ) : (
                <>
                  <TouchableOpacity
                    style={styles.proofUploadBtn}
                    onPress={handlePickProofPhoto}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="camera-outline" size={20} color={colors.textPrimary} style={{ marginRight: 8 }} />
                    <Text style={styles.proofUploadBtnText}>Take or Upload Verification Selfie</Text>
                  </TouchableOpacity>
                  <Text style={styles.inputHelperText}>
                    Required: Upload a clear selfie showing your face to verify your identity.
                  </Text>
                </>
              )}
            </View>

            {/* Error Message Box */}
            {verificationError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{verificationError}</Text>
              </View>
            )}

            {/* Next Button */}
            <TouchableOpacity
              style={[styles.primaryPillBtn, !isStep1Valid && { opacity: 0.5 }]}
              disabled={!isStep1Valid}
              onPress={() => {
                if (!nameValidation.valid) {
                  setVerificationError(nameValidation.error || 'Please enter your full legal name.');
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  return;
                }
                if (!phoneFieldValidation.valid) {
                  setVerificationError(phoneFieldValidation.error || 'Please enter a valid phone number.');
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  return;
                }
                if (!locationValid) {
                  setVerificationError('Please select or enter your commercial hub.');
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  return;
                }
                if (!nidaValidation.valid) {
                  setVerificationError(nidaValidation.error || 'NIDA number must be exactly 20 digits.');
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  return;
                }
                if (!selfieValid) {
                  setVerificationError('Please take or upload a clear selfie photo for identity verification.');
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  return;
                }

                setVerificationError(null);
                triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                onFlowStepChange(2);
              }}
              activeOpacity={0.88}
            >
              <Text style={styles.primaryPillBtnText}>Next</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 2: VERIFICATION DURATION & COIN WALLET PAYMENT */}
        {flowStep === 2 && (
          <View style={styles.card}>
            {/* Spacious Obsidian Coin Wallet Hero Card with Direct Recharge */}
            <View style={styles.walletHeroCard}>
              <View style={styles.walletHeroTopRow}>
                <Text style={styles.walletHeroLabel}>NIA COIN WALLET</Text>
                <TouchableOpacity
                  style={styles.walletHeroRechargeBtn}
                  onPress={() => {
                    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                    onOpenRecharge?.();
                  }}
                  activeOpacity={0.85}
                >
                  <Ionicons name="add" size={14} color={colors.textPrimary} style={{ marginRight: 3 }} />
                  <Text style={styles.walletHeroRechargeText}>Recharge</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.walletHeroBalanceRow}>
                <NiaCoinIcon size={28} style={{ marginRight: 9 }} />
                <Text style={styles.walletHeroBalanceVal}>
                  {coinsBalance.toLocaleString('en-US')}
                </Text>
                <Text style={styles.walletHeroBalanceUnit}>Coins</Text>
              </View>

              <Text style={styles.walletHeroFiatEquiv}>
                ≈ {(coinsBalance * COIN_EXCHANGE_CONFIG.TZS_PER_COIN).toLocaleString('en-US')} TZS · 1 Coin = 10 TZS
              </Text>

              <View style={styles.walletHeroDivider} />

              <View style={styles.walletHeroStatusRow}>
                <Ionicons
                  name={hasEnoughCoins ? 'checkmark-circle' : 'alert-circle'}
                  size={15}
                  color={hasEnoughCoins ? '#34D399' : '#FCA5A5'}
                  style={{ marginRight: 6 }}
                />
                <Text
                  style={[
                    styles.walletHeroStatusText,
                    { color: hasEnoughCoins ? '#A7F3D0' : '#FECACA' },
                  ]}
                >
                  {hasEnoughCoins
                    ? `Ready to activate ${selectedDuration.label} verification`
                    : `Need +${deficitCoins.toLocaleString('en-US')} more coins · Tap Recharge above`}
                </Text>
              </View>
            </View>

            <Text style={styles.sectionHeading}>Select Duration</Text>
            <Text style={styles.sectionSub}>
              Choose how long your Black Badge stays active. Paid directly from your Nia Coin Wallet (1 Coin = 10 TZS).
            </Text>

            {/* Duration Grid */}
            <View style={styles.durationsGrid}>
              {VERIFICATION_DURATIONS.map((dur) => {
                const isSelected = selectedDuration.id === dur.id;
                return (
                  <TouchableOpacity
                    key={dur.id}
                    style={[
                      styles.durationCard,
                      isSelected && styles.durationCardSelected,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedDuration(dur);
                    }}
                    activeOpacity={0.8}
                  >
                    {dur.badge && (
                      <View style={styles.durationBadge}>
                        <Text style={styles.durationBadgeText}>{dur.badge}</Text>
                      </View>
                    )}
                    <View style={styles.durationCardTopRow}>
                      <Text
                        style={[
                          styles.durationCardLabel,
                          isSelected && styles.durationCardLabelSelected,
                        ]}
                      >
                        {dur.label}
                      </Text>
                      {isSelected && (
                        <Ionicons name="checkmark-circle" size={17} color={colors.textPrimary} />
                      )}
                    </View>
                    <View style={styles.durationCardCoinRow}>
                      <NiaCoinIcon size={17} style={{ marginRight: 6 }} />
                      <Text
                        style={[
                          styles.durationCardCoins,
                          isSelected && styles.durationCardCoinsSelected,
                        ]}
                      >
                        {dur.coinsFormatted}
                      </Text>
                    </View>
                    <Text style={styles.durationCardCoinSub}>{dur.tzsFormatted}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Summary Breakdown */}
            <View style={styles.summaryBox}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Selected Plan</Text>
                <Text style={styles.summaryValue}>{selectedDuration.label} Black Badge</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Total Cost</Text>
                <Text style={styles.summaryValue}>
                  {selectedDuration.coinsFormatted} Coins ({selectedDuration.tzsFormatted})
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>
                  {hasEnoughCoins ? 'Balance After Payment' : 'Coins Needed'}
                </Text>
                <Text
                  style={[
                    styles.summaryValue,
                    !hasEnoughCoins && { color: '#DC2626' },
                  ]}
                >
                  {hasEnoughCoins
                    ? `${(coinsBalance - selectedDuration.coins).toLocaleString('en-US')} Coins`
                    : `${deficitCoins.toLocaleString('en-US')} Coins`}
                </Text>
              </View>
            </View>

            {/* Error Message Box */}
            {verificationError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{verificationError}</Text>
              </View>
            )}

            {/* Submit or Top Up Button */}
            <TouchableOpacity
              style={[styles.primaryPillBtn, isSubmitting && { opacity: 0.6 }]}
              disabled={isSubmitting}
              onPress={handleSubmitPayment}
              activeOpacity={0.88}
            >
              {isSubmitting ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.primaryPillBtnText}>Submitting...</Text>
                </View>
              ) : hasEnoughCoins ? (
                <Text style={styles.primaryPillBtnText}>
                  Pay {selectedDuration.coinsFormatted} Coins & Submit
                </Text>
              ) : (
                <Text style={styles.primaryPillBtnText}>
                  Top Up {deficitCoins.toLocaleString('en-US')} Coins
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 3: APPLICATION SUBMITTED RECEIPT */}
        {flowStep === 3 && (
          <View style={[styles.card, { alignItems: 'center', paddingVertical: 28 }]}>
            <View style={styles.successIconCircle}>
              <Ionicons name="checkmark-circle" size={44} color="#10B981" />
            </View>
            <Text style={styles.successTitle}>Application Submitted!</Text>
            <Text style={styles.successSub}>
              {selectedDuration.coinsFormatted} Coins ({selectedDuration.label} Black Badge) paid from your Nia Wallet.
            </Text>
            <View style={styles.successInfoBox}>
              <Text style={styles.successInfoText}>
                Remaining Wallet Balance: {balanceAfterPayment.toLocaleString('en-US')} Coins. Our Trust & Safety team is reviewing your NIDA details and will activate your Black Badge within 2–24 hours.
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.primaryPillBtn, { width: '100%', marginTop: 20 }]}
              onPress={() => {
                triggerHaptic();
                onFlowStepChange(null);
                setIsPendingReview(true);
              }}
              activeOpacity={0.88}
            >
              <Text style={styles.primaryPillBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  // =============================================================
  // 4. STATE: UNVERIFIED - VALUE PROPOSITION LANDING
  // =============================================================
  return (
    <View style={styles.container}>
      {/* Hero Badge Section (No darkish background, no boundary around badge, no button) */}
      <View style={styles.heroLandingWrap}>
        <Image
          source={require('../../../../assets/black-badge.png')}
          style={styles.heroLandingBadgeImg}
          contentFit="contain"
          tintColor={colors.logoTint}
        />

        <Text style={styles.heroLandingTitle}>Get Verified on Nia</Text>
        <Text style={styles.heroLandingSub}>
          Unlock the official Black Badge, build authentic trust with buyers, and increase your store inquiries by up to 300%.
        </Text>
      </View>

      {/* Why Get Verified Card (Only Pure Black Icons) */}
      <View style={styles.card}>
        <Text style={styles.cardHeaderTitle}>Why Get Verified?</Text>

        <View style={styles.benefitItem}>
          <View style={styles.benefitIconWrap}>
            <Ionicons name="ribbon-outline" size={22} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.benefitTitle}>Official Black Trust Badge</Text>
            <Text style={styles.benefitDesc}>
              The signature Nia Black Badge appears right beside your merchant name on every product post and profile.
            </Text>
          </View>
        </View>

        <View style={styles.benefitDivider} />

        <View style={styles.benefitItem}>
          <View style={styles.benefitIconWrap}>
            <Ionicons name="trending-up-outline" size={22} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.benefitTitle}>3x Higher Conversion</Text>
            <Text style={styles.benefitDesc}>
              Verified merchants receive up to 300% more direct calls and WhatsApp buyer inquiries across Tanzania.
            </Text>
          </View>
        </View>

        <View style={styles.benefitDivider} />

        <View style={styles.benefitItem}>
          <View style={styles.benefitIconWrap}>
            <Ionicons name="search-outline" size={22} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.benefitTitle}>AI Recommendation Priority</Text>
            <Text style={styles.benefitDesc}>
              Nia AI search models and category feeds prioritize listings published by verified merchants.
            </Text>
          </View>
        </View>
      </View>

      {/* Apply For Verification Button (Pure Black, White Text, No Icon) */}
      <TouchableOpacity
        style={styles.landingApplyBtn}
        onPress={() => {
          triggerHaptic();
          onFlowStepChange(1);
        }}
        activeOpacity={0.88}
      >
        <Text style={styles.landingApplyBtnText}>Apply for Verification</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.cardBg,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  cardHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 14,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  sectionSub: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: 18,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  labelWithBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  operatorBadge: {
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  operatorBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  textInput: {
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    fontSize: 14,
    color: colors.textPrimary,
  },
  textInputError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  inlineErrorHint: {
    fontSize: 11.5,
    color: colors.danger,
    marginTop: 5,
    fontWeight: '600',
  },
  validInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  operatorMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  locationInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  locationTextInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  locationSuggestionsBox: {
    marginTop: 6,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  locationSuggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  locationSuggestionText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  proofUploadBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  proofUploadBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  proofPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 10,
  },
  proofPreviewImg: {
    width: 56,
    height: 56,
    borderRadius: 10,
    backgroundColor: colors.border,
  },
  proofPreviewTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  proofPreviewSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  proofActionLinks: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 6,
  },
  proofLinkChange: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  proofLinkRemove: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  walletHeroCard: {
    backgroundColor: colors.heroCardBg,
    borderRadius: 18,
    paddingVertical: 18,
    paddingHorizontal: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  walletHeroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  walletHeroLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.65)',
    letterSpacing: 0.9,
  },
  walletHeroRechargeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  walletHeroRechargeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  walletHeroBalanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  walletHeroBalanceVal: {
    fontSize: 28,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  walletHeroBalanceUnit: {
    fontSize: 14,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.72)',
    marginLeft: 6,
  },
  walletHeroFiatEquiv: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.58)',
    marginTop: 5,
  },
  walletHeroDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginVertical: 13,
  },
  walletHeroStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletHeroStatusText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  durationBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primaryBg,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginBottom: 6,
  },
  durationBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.primaryText,
    letterSpacing: 0.5,
  },
  summaryBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  summaryLabel: {
    fontSize: 12.5,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  summaryValue: {
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 8,
  },
  inputHelperText: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 4,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 12,
    padding: 10,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 12,
    color: colors.danger,
    flex: 1,
    fontWeight: '600',
  },
  durationSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  durationsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  durationCard: {
    width: '48.5%',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 10,
  },
  durationCardSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.cardBg,
  },
  durationCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  durationCardLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  durationCardLabelSelected: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  durationCardCoinRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  durationCardCoins: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  durationCardCoinsSelected: {
    color: colors.textPrimary,
  },
  durationCardCoinSub: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  networkIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 16,
  },
  networkLogoCard: {
    width: 72,
    height: 54,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  networkLogoCardActive: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.cardBg,
  },
  networkLogoClip: {
    width: 42,
    height: 42,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  networkLogoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
  },
  feeBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 18,
  },
  feeBannerLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  feeBannerSub: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  feeBannerPrice: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  primaryPillBtn: {
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryPillBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primaryText,
  },
  heroLandingWrap: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 20,
    paddingHorizontal: 12,
  },
  heroLandingBadgeImg: {
    width: 48,
    height: 48,
    marginBottom: 14,
  },
  heroLandingTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 8,
    textAlign: 'center',
  },
  heroLandingSub: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 8,
  },
  landingApplyBtn: {
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 20,
  },
  landingApplyBtnText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.primaryText,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
  },
  benefitIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  benefitTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 3,
  },
  benefitDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  benefitDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: 4,
  },
  stepInfoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  stepNumberBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    marginTop: 2,
  },
  stepNumberText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryText,
  },
  stepInfoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  stepInfoDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  verifiedHeroCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  verifiedBadgeCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  verifiedHeroBadgeImg: {
    width: 36,
    height: 36,
  },
  verifiedHeroTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  verifiedHeroSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 14,
  },
  verifiedActiveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successBg,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  verifiedActiveChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.success,
  },
  credentialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  credentialIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  credentialLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  credentialValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 1,
  },
  credentialDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: 4,
  },
  pendingCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pendingIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(217, 119, 6, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  pendingTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#D97706',
    marginBottom: 6,
  },
  pendingSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 12,
  },
  pendingTimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(217, 119, 6, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pendingTimeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
  },
  submittedInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  submittedLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  submittedValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  reapplyOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
    backgroundColor: colors.secondaryBg,
  },
  reapplyOutlineBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.secondaryText,
  },
  successIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  successTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  successSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  successInfoBox: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    width: '100%',
  },
  successInfoText: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    textAlign: 'center',
  },
});
