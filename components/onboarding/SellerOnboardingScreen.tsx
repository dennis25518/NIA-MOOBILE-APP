import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { TermsView } from '../settings/profile-settings/subviews/TermsView';
import {
  CountryConfig,
  SUPPORTED_COUNTRIES,
  sendSellerOtp,
  verifySellerOtp,
  saveSellerProfile,
} from '../../lib/auth/sellerAuth';
import { supabase } from '../../lib/core/supabase';
import {
  fetchAllSellersDirectory,
  bulkFollowSellers,
} from '../../lib/auth/followService';
import {
  syncContactsOnNia,
  MatchedContactSeller,
} from '../../lib/auth/contactSyncService';
import { SellerProfile, SupabaseLocationItem } from '../../types/marketplace';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    Haptics.impactAsync(style);
  } catch {}
};

const MONTHS = [
  { num: 1, short: 'Jan', full: 'January' },
  { num: 2, short: 'Feb', full: 'February' },
  { num: 3, short: 'Mar', full: 'March' },
  { num: 4, short: 'Apr', full: 'April' },
  { num: 5, short: 'May', full: 'May' },
  { num: 6, short: 'Jun', full: 'June' },
  { num: 7, short: 'Jul', full: 'July' },
  { num: 8, short: 'Aug', full: 'August' },
  { num: 9, short: 'Sep', full: 'September' },
  { num: 10, short: 'Oct', full: 'October' },
  { num: 11, short: 'Nov', full: 'November' },
  { num: 12, short: 'Dec', full: 'December' },
];

const GENDER_OPTIONS: Array<{ id: string; label: string; icon: any }> = [
  { id: 'male', label: 'Male', icon: 'male-outline' },
  { id: 'female', label: 'Female', icon: 'female-outline' },
  { id: 'prefer_not_to_say', label: 'Prefer not to say', icon: 'person-outline' },
];

function computeAgeFromParts(yearStr: string, monthNum: number, dayStr: string): {
  valid: boolean;
  age: number | null;
  isoDate: string | null;
  error?: string;
} {
  const y = parseInt(yearStr, 10);
  const d = parseInt(dayStr, 10);
  if (!y || !d || !monthNum || yearStr.length < 4) {
    return { valid: false, age: null, isoDate: null };
  }
  const now = new Date();
  const currentYear = now.getFullYear();
  if (y < 1920 || y > currentYear) {
    return { valid: false, age: null, isoDate: null, error: 'Enter a valid birth year' };
  }
  const maxDaysInMonth = new Date(y, monthNum, 0).getDate();
  if (d < 1 || d > maxDaysInMonth) {
    return { valid: false, age: null, isoDate: null, error: `Day must be between 1 and ${maxDaysInMonth}` };
  }
  const dob = new Date(y, monthNum - 1, d);
  let age = currentYear - y;
  const mDiff = now.getMonth() - (monthNum - 1);
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d)) {
    age--;
  }
  if (age < 13) {
    return { valid: false, age, isoDate: null, error: 'You must be at least 13 years old to join Nia' };
  }
  if (age > 110) {
    return { valid: false, age, isoDate: null, error: 'Please enter a valid date of birth' };
  }
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return {
    valid: true,
    age,
    isoDate: `${y}-${pad(monthNum)}-${pad(d)}`,
  };
}

interface SellerOnboardingScreenProps {
  onAuthenticated: (seller: any) => void;
  initialView?: 'onboarding' | 'phone';
  isAddAccountMode?: boolean;
  addAccountIntent?: 'existing' | 'create';
  onCancel?: () => void;
  prefillPhone?: string | null;
}

function resolveCountryAndLocalPhone(prefill?: string | null): {
  country: CountryConfig;
  localPhone: string;
} {
  const defaultCountry = SUPPORTED_COUNTRIES[0];
  const raw = String(prefill || '').trim();
  if (!raw) {
    return { country: defaultCountry, localPhone: '' };
  }
  const digitsOnly = raw.replace(/\D/g, '');
  for (const c of SUPPORTED_COUNTRIES) {
    const codeDigits = c.code.replace(/\D/g, '');
    if (digitsOnly.startsWith(codeDigits)) {
      return {
        country: c,
        localPhone: digitsOnly.slice(codeDigits.length),
      };
    }
  }
  return { country: defaultCountry, localPhone: raw };
}

export const SellerOnboardingScreen: React.FC<SellerOnboardingScreenProps> = ({
  onAuthenticated,
  initialView = 'onboarding',
  isAddAccountMode = false,
  addAccountIntent,
  onCancel,
  prefillPhone = null,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Screen views: 'onboarding' | 'phone' | 'otp' | 'account_setup'
  const [viewState, setViewState] = useState<'onboarding' | 'phone' | 'otp' | 'account_setup'>(initialView);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // Onboarding bottom section entrance & button micro-interaction animations
  const textFade = useRef(new Animated.Value(0)).current;
  const textSlide = useRef(new Animated.Value(22)).current;
  const ctaFade = useRef(new Animated.Value(0)).current;
  const ctaSlide = useRef(new Animated.Value(18)).current;
  const ctaScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (viewState !== 'onboarding') return;
    textFade.setValue(0);
    textSlide.setValue(22);
    ctaFade.setValue(0);
    ctaSlide.setValue(18);

    Animated.sequence([
      Animated.parallel([
        Animated.timing(textFade, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(textSlide, {
          toValue: 0,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(ctaFade, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(ctaSlide, {
          toValue: 0,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [viewState, textFade, textSlide, ctaFade, ctaSlide]);

  const initialResolvedPhone = useMemo(
    () => resolveCountryAndLocalPhone(prefillPhone),
    [prefillPhone]
  );

  // Country selection (Tanzania default)
  const [selectedCountry, setSelectedCountry] = useState<CountryConfig>(
    initialResolvedPhone.country
  );
  const [showCountryModal, setShowCountryModal] = useState(false);

  // Help modal
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Phone input state
  const [phone, setPhone] = useState(initialResolvedPhone.localPhone);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isAddAccountMode || viewState !== 'phone' || !onCancel) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [isAddAccountMode, viewState, onCancel]);

  // OTP state
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [activeOtpIndex, setActiveOtpIndex] = useState(0);
  const [resendTimer, setResendTimer] = useState(45);
  const [canResend, setCanResend] = useState(false);
  const otpInputRefs = useRef<any[]>([]);

  // -----------------------------------------------------------------
  // 6-STEP INSTAGRAM-STYLE NEW USER ACCOUNT CREATION STATE
  // Step 1: Full Real Name
  // Step 2: Date of Birth
  // Step 3: Gender
  // Step 4: Location (Supabase verified locations)
  // Step 5: Profile Photo (Upload to Supabase Storage or Skip)
  // Step 6: Follow >= 3 Real Nia Accounts
  // -----------------------------------------------------------------
  const [setupStep, setSetupStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [pendingUserId, setPendingUserId] = useState('');
  const [createdSeller, setCreatedSeller] = useState<SellerProfile | null>(null);

  // Step 1: Full Real Name
  const [fullName, setFullName] = useState('');

  // Step 2: Date of Birth
  const [dobMonth, setDobMonth] = useState<number>(1);
  const [dobDay, setDobDay] = useState<string>('');
  const [dobYear, setDobYear] = useState<string>('');
  const [showMonthPicker, setShowMonthPicker] = useState(false);

  // Step 3: Gender
  const [gender, setGender] = useState<string>('');

  // Step 4: Location (Verified Supabase locations)
  const [location, setLocation] = useState('');
  const [locationSearch, setLocationSearch] = useState('');
  const [dbLocations, setDbLocations] = useState<SupabaseLocationItem[]>([]);
  const [isLoadingLocations, setIsLoadingLocations] = useState(false);
  const locationTimerRef = useRef<any>(null);

  // Step 5: Profile Photo
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Step 6: Follow >= 3 Accounts (+ Contact Sync)
  const [suggestedAccounts, setSuggestedAccounts] = useState<SellerProfile[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [selectedFollowIds, setSelectedFollowIds] = useState<string[]>([]);
  const [finishingOnboarding, setFinishingOnboarding] = useState(false);
  const [contactMatchIds, setContactMatchIds] = useState<string[]>([]);
  const [isSyncingOnboardingContacts, setIsSyncingOnboardingContacts] = useState(false);
  const [onboardingContactsSynced, setOnboardingContactsSynced] = useState(false);

  // Countdown timer for OTP resend
  useEffect(() => {
    let interval: any;
    if (viewState === 'otp' && resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => {
          if (prev <= 1) {
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [viewState, resendTimer]);

  // Fetch default verified locations when entering Step 4
  const fetchDefaultLocations = async () => {
    setIsLoadingLocations(true);
    try {
      const { data, error } = await supabase
        .from('locations')
        .select('id, name, ward, district, region, is_popular_hub')
        .eq('is_active', true)
        .order('is_popular_hub', { ascending: false })
        .order('name', { ascending: true })
        .limit(25);

      if (!error && data) {
        setDbLocations(data);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingLocations(false);
    }
  };

  useEffect(() => {
    if (viewState === 'account_setup' && setupStep === 4 && dbLocations.length === 0) {
      fetchDefaultLocations();
    }
  }, [viewState, setupStep]);

  const handleLocationSearchChange = (text: string) => {
    setLocationSearch(text);
    if (locationTimerRef.current) clearTimeout(locationTimerRef.current);

    const trimmed = text.trim();
    if (!trimmed) {
      fetchDefaultLocations();
      return;
    }

    setIsLoadingLocations(true);
    locationTimerRef.current = setTimeout(async () => {
      try {
        const clean = trimmed.replace(/[%_,]/g, ' ').trim();
        const { data, error } = await supabase
          .from('locations')
          .select('id, name, ward, district, region, is_popular_hub')
          .eq('is_active', true)
          .or(`name.ilike.%${clean}%,ward.ilike.%${clean}%,district.ilike.%${clean}%,region.ilike.%${clean}%`)
          .limit(30);

        if (!error && data) {
          setDbLocations(data);
        } else {
          setDbLocations([]);
        }
      } catch {
        setDbLocations([]);
      } finally {
        setIsLoadingLocations(false);
      }
    }, 250);
  };

  const formatLocationLabel = (loc: SupabaseLocationItem) => {
    const secondDetail =
      loc.ward && loc.ward.toLowerCase() !== loc.name.toLowerCase()
        ? loc.ward
        : loc.district || loc.region || '';
    return secondDetail ? `${loc.name}, ${secondDetail}` : loc.name;
  };

  // Load real Nia accounts for Step 6 prioritized by user's selected location
  const loadSuggestedAccounts = async (userId: string, userLocation: string) => {
    setLoadingSuggestions(true);
    try {
      const allSellers = await fetchAllSellersDirectory(userId, 50);
      const locTokens = userLocation
        .toLowerCase()
        .split(/[,\s]+/)
        .filter((t) => t.length >= 3);

      const ranked = [...allSellers].sort((a, b) => {
        const scoreOf = (s: SellerProfile) => {
          let score = 0;
          const sLoc = (s.location || '').toLowerCase();
          if (locTokens.some((tok) => sLoc.includes(tok))) score += 30;
          if (s.is_verified) score += 20;
          if (s.avatar_url) score += 10;
          score += Math.min(20, Number(s.followers_count || 0));
          return score;
        };
        return scoreOf(b) - scoreOf(a);
      });

      setSuggestedAccounts(ranked);
    } catch {
      setSuggestedAccounts([]);
    } finally {
      setLoadingSuggestions(false);
    }
  };

  // Privacy-First Contact Sync on Onboarding Step 6
  const handleSyncContactsOnboarding = async () => {
    const uid = createdSeller?.id || pendingUserId;
    if (!uid || isSyncingOnboardingContacts) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSyncingOnboardingContacts(true);
    try {
      const res = await syncContactsOnNia(uid, { interactive: true });
      if (res.permissionDenied) {
        Alert.alert(
          'Contacts Permission',
          'You can enable Contacts access in your phone settings anytime to find friends on NIA.'
        );
        return;
      }
      if (res.ok) {
        setOnboardingContactsSynced(true);
        const matches: MatchedContactSeller[] = res.matches || [];
        const matchIdList = matches.map((m) => m.id);
        setContactMatchIds(matchIdList);

        if (matches.length > 0) {
          setSuggestedAccounts((prev) => {
            const matchSet = new Set(matchIdList);
            const others = prev.filter((item) => !matchSet.has(item.id));
            return [...(matches as SellerProfile[]), ...others];
          });
        }
      }
    } finally {
      setIsSyncingOnboardingContacts(false);
    }
  };

  // Send OTP
  const handleSendOtp = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const cleanDigits = phone.replace(/\D/g, '');

    if (!cleanDigits || cleanDigits.length < 8) {
      Alert.alert('Phone Required', `Please enter a valid mobile number for ${selectedCountry.name}`);
      return;
    }

    setLoading(true);
    try {
      const res = await sendSellerOtp(phone, selectedCountry.code);
      if (!res.success) {
        Alert.alert('Error', res.error || 'Failed to send verification code.');
        return;
      }

      setViewState('otp');
      setOtpDigits(['', '', '', '', '', '']);
      setActiveOtpIndex(0);
      setResendTimer(45);
      setCanResend(false);
      setTimeout(() => otpInputRefs.current[0]?.focus(), 250);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Network error sending code.');
    } finally {
      setLoading(false);
    }
  };

  // OTP Input Changes
  const handleOtpChange = (text: string, index: number) => {
    const digit = text.slice(-1);
    const updated = [...otpDigits];
    updated[index] = digit;
    setOtpDigits(updated);

    if (digit && index < 5) {
      setActiveOtpIndex(index + 1);
      otpInputRefs.current[index + 1]?.focus();
    } else if (!digit && index > 0) {
      setActiveOtpIndex(index - 1);
    }

    if (index === 5 && digit) {
      const fullCode = updated.join('');
      if (fullCode.length === 6) {
        verifyCode(fullCode);
      }
    }
  };

  const handleOtpKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === 'Backspace' && !otpDigits[index] && index > 0) {
      setActiveOtpIndex(index - 1);
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  // Verify Code -> Existing user goes straight to feed; New user enters 6-step account creation
  const verifyCode = async (codeToVerify?: string) => {
    const token = codeToVerify || otpDigits.join('');
    if (token.length !== 6) {
      Alert.alert('Incomplete Code', 'Please enter the complete 6-digit verification code.');
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setLoading(true);

    try {
      const res = await verifySellerOtp(phone, token, selectedCountry.code);
      if (!res.success) {
        Alert.alert('Verification Failed', res.error || 'Invalid or expired code.');
        setLoading(false);
        return;
      }

      // If returning account with completed profile was found directly
      if (res.seller && res.seller.full_name && res.seller.onboarding_completed !== false) {
        triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
        onAuthenticated(res.seller);
        return;
      }

      // Double-check database
      let foundSeller = res.seller || null;
      if (!foundSeller && res.userId) {
        const { data: byId } = await supabase
          .from('sellers')
          .select('*')
          .eq('id', res.userId)
          .maybeSingle();
        foundSeller = byId;
      }

      if (!foundSeller) {
        const cleanDigits = phone.replace(/\D/g, '');
        const { data: byPhone } = await supabase
          .from('sellers')
          .select('*')
          .or(`phone.ilike.%${cleanDigits.slice(-8)}%`)
          .maybeSingle();
        foundSeller = byPhone;
      }

      if (foundSeller && foundSeller.full_name && foundSeller.onboarding_completed !== false) {
        triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
        onAuthenticated(foundSeller);
      } else {
        const uid = res.userId || (await supabase.auth.getUser()).data.user?.id || '';
        setPendingUserId(uid);
        // Pre-fill any partial info if present
        if (foundSeller?.full_name) setFullName(foundSeller.full_name);
        if (foundSeller?.location) setLocation(foundSeller.location);
        if (foundSeller?.gender) setGender(foundSeller.gender);
        if (foundSeller?.avatar_url) setAvatarUri(foundSeller.avatar_url);
        setSetupStep(1);
        setViewState('account_setup');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  // Photo picker helpers (Step 5)
  const handlePickFromGallery = async () => {
    triggerHaptic();
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Photo library permission is required.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setAvatarUri(result.assets[0].uri);
    }
  };

  const handleTakePhoto = async () => {
    triggerHaptic();
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Camera permission is required.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setAvatarUri(result.assets[0].uri);
    }
  };

  const dobResult = useMemo(
    () => computeAgeFromParts(dobYear, dobMonth, dobDay),
    [dobYear, dobMonth, dobDay]
  );

  // Save profile at end of Step 5 and transition into Step 6 (Follow >= 3 Accounts)
  const handleSaveProfileAndContinueToFollow = async (skipPhoto = false) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      Alert.alert('Name Required', 'Please enter your full name.');
      setSetupStep(1);
      return;
    }

    setSavingProfile(true);
    try {
      const result = await saveSellerProfile({
        userId: pendingUserId,
        phone,
        fullName: cleanName,
        location: location.trim() || 'Dar es Salaam, Tanzania',
        avatarUrl: skipPhoto ? null : avatarUri,
        dateOfBirth: dobResult.isoDate,
        gender: gender || null,
        onboardingCompleted: false, // Completed after Step 6 (Follow >= 3)
        countryCode: selectedCountry.code,
      });

      if (!result.success || !result.seller) {
        Alert.alert('Save Failed', result.error || 'Could not save your profile. Please try again.');
        return;
      }

      setCreatedSeller(result.seller);
      setSetupStep(6);
      loadSuggestedAccounts(result.seller.id, location.trim());
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save your profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleSuggestedFollow = (targetId: string) => {
    triggerHaptic();
    setSelectedFollowIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId]
    );
  };

  // Complete Step 6 -> Persist real follows + mark onboarding_completed = true -> Enter Feed
  const handleFinishOnboarding = async () => {
    const uid = createdSeller?.id || pendingUserId;
    if (!uid) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    setFinishingOnboarding(true);
    try {
      if (selectedFollowIds.length > 0) {
        await bulkFollowSellers(uid, selectedFollowIds);
      }

      // Mark onboarding completed
      const { supabase } = await import('../../lib/core/supabase');
      const { data: finalSeller } = await supabase
        .from('sellers')
        .update({ onboarding_completed: true, updated_at: new Date().toISOString() })
        .eq('id', uid)
        .select('*')
        .single();

      onAuthenticated(finalSeller || { ...(createdSeller || {}), id: uid, onboarding_completed: true });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not finish setup. Please try again.');
    } finally {
      setFinishingOnboarding(false);
    }
  };

  // =========================================================================
  // VIEW 1: WELCOME SCREEN
  // =========================================================================
  if (viewState === 'onboarding') {
    return (
      <View style={styles.whiteOnboardingContainer}>
        <StatusBar style={colors.statusBar} />

        <SafeAreaView edges={['top']} style={styles.heroImageWrapper}>
          <Image
            source={require('../../assets/hero.webp')}
            style={styles.heroImage}
            contentFit="contain"
            priority="high"
          />
        </SafeAreaView>

        <LinearGradient
          colors={
            isDark
              ? ['rgba(0,0,0,0)', 'rgba(0,0,0,0.4)', 'rgba(0,0,0,0.85)', '#000000']
              : ['rgba(0,0,0,0)', 'rgba(0,0,0,0.02)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.10)']
          }
          locations={[0, 0.35, 0.7, 1]}
          style={styles.bottomGradientWrapper}
        >
          <SafeAreaView edges={['bottom']} style={styles.onboardingBottomArea}>
            <Animated.View
              style={[
                styles.onboardingTextGroup,
                { opacity: textFade, transform: [{ translateY: textSlide }] },
              ]}
            >
              <Text style={styles.onboardingHeading}>Sell Beyond Limits</Text>
              <Text style={styles.onboardingSubheading}>
                Discover local goods, follow trusted sellers, and connect with people looking for what you offer.
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                opacity: ctaFade,
                transform: [{ translateY: ctaSlide }, { scale: ctaScale }],
              }}
            >
              <TouchableOpacity
                style={styles.blackPillButton}
                onPressIn={() => {
                  Animated.spring(ctaScale, {
                    toValue: 0.96,
                    useNativeDriver: true,
                    speed: 50,
                    bounciness: 4,
                  }).start();
                }}
                onPressOut={() => {
                  Animated.spring(ctaScale, {
                    toValue: 1,
                    useNativeDriver: true,
                    speed: 40,
                    bounciness: 6,
                  }).start();
                }}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  AsyncStorage.setItem('@nia_has_seen_onboarding_v1', 'true').catch(() => {});
                  setViewState('phone');
                }}
                activeOpacity={0.9}
              >
                <Text style={styles.blackPillButtonText}>Get Started</Text>
              </TouchableOpacity>

              <Text style={styles.termsLinerText}>
                By continuing, you agree to our{' '}
                <Text
                  style={styles.termsLinerLink}
                  onPress={() => {
                    triggerHaptic();
                    setShowTermsModal(true);
                  }}
                >
                  Terms &amp; Conditions
                </Text>
              </Text>
            </Animated.View>
          </SafeAreaView>
        </LinearGradient>

        {/* Terms & Conditions Modal */}
        <Modal
          visible={showTermsModal}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setShowTermsModal(false)}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
            <View style={styles.termsModalHeader}>
              <Text style={styles.termsModalTitle}>Terms &amp; Conditions</Text>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setShowTermsModal(false);
                }}
                style={styles.navBackButton}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
              showsVerticalScrollIndicator={false}
            >
              <TermsView />
            </ScrollView>
          </SafeAreaView>
        </Modal>
      </View>
    );
  }

  // =========================================================================
  // VIEW 2: PHONE INPUT SCREEN
  // =========================================================================
  if (viewState === 'phone') {
    return (
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <SafeAreaView style={styles.whiteMobileContainer}>
          <StatusBar style={colors.statusBar} />

          <View style={styles.topHeaderBar}>
            {isAddAccountMode && onCancel ? (
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  onCancel();
                }}
                style={styles.navBackButton}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            ) : initialView === 'phone' ? (
              <View style={styles.navBackButton} />
            ) : (
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setViewState('onboarding');
                }}
                style={styles.navBackButton}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => {
                triggerHaptic();
                setShowHelpModal(true);
              }}
              style={styles.helpPillButton}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              activeOpacity={0.8}
            >
              <Text style={styles.helpPillText}>Help?</Text>
            </TouchableOpacity>
          </View>

          <KeyboardAvoidingView
            behavior="padding"
            style={styles.mobileBody}
          >
            <ScrollView
              contentContainerStyle={styles.mobileScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.mobileScreenTitle}>
                {isAddAccountMode
                  ? addAccountIntent === 'existing'
                    ? 'Log in to existing account'
                    : addAccountIntent === 'create'
                    ? 'Create new account'
                    : 'Add another account'
                  : 'Enter your phone'}
              </Text>
              <Text style={styles.mobileScreenSubtitle}>
                {isAddAccountMode
                  ? addAccountIntent === 'existing'
                    ? 'Enter the phone number linked to your existing Nia account.'
                    : addAccountIntent === 'create'
                    ? 'Enter a phone number to create a new Nia account.'
                    : 'Sign in with another phone number to switch between up to 5 Nia accounts.'
                  : 'We will send an SMS verification code to sign in or create your Nia account.'}
              </Text>

              <Text style={styles.inputFieldHeaderLabel}>Enter Your Phone Number</Text>

              <View style={styles.phoneInputRow}>
                <TouchableOpacity
                  style={styles.countryPickerButton}
                  onPress={() => {
                    triggerHaptic();
                    setShowCountryModal(true);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.countryFlagText}>{selectedCountry.flag}</Text>
                  <Ionicons name="chevron-down" size={16} color={colors.textSecondary} style={{ marginLeft: 6 }} />
                </TouchableOpacity>

                <View style={styles.phoneNumberBox}>
                  <Text style={styles.phoneCodePrefix}>{selectedCountry.code}</Text>
                  <TextInput
                    style={styles.phoneTextInput}
                    placeholder={selectedCountry.placeholder}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="phone-pad"
                    value={phone}
                    onChangeText={setPhone}
                    autoFocus={true}
                  />
                </View>
              </View>

              <Text style={styles.phoneHelperText}>
                Supported in {selectedCountry.name}. Standard SMS rates apply.
              </Text>
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[
                  styles.blackPillButton,
                  (loading || phone.replace(/\D/g, '').length < 7) && styles.buttonDisabled,
                ]}
                onPress={handleSendOtp}
                disabled={loading || phone.replace(/\D/g, '').length < 7}
                activeOpacity={0.88}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.blackPillButtonText}>Continue</Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>

          {/* Country Selection Modal */}
          <Modal
            visible={showCountryModal}
            animationType="slide"
            transparent={true}
            onRequestClose={() => setShowCountryModal(false)}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.countrySheetContent}>
                <View style={styles.sheetHandle} />
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.sheetTitle}>Select Country</Text>
                  <TouchableOpacity onPress={() => setShowCountryModal(false)}>
                    <Ionicons name="close" size={24} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.sheetSubtitle}>
                  Choose your market destination to receive the SMS OTP code:
                </Text>

                {SUPPORTED_COUNTRIES.map((c) => {
                  const isSelected = selectedCountry.id === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.countryRowOption,
                        isSelected && styles.countryRowOptionActive,
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        setSelectedCountry(c);
                        setShowCountryModal(false);
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.countryRowLeft}>
                        <Text style={styles.countryRowFlag}>{c.flag}</Text>
                        <View style={{ marginLeft: 12 }}>
                          <Text style={styles.countryRowName}>{c.name}</Text>
                          <Text style={styles.countryRowCode}>{c.code}</Text>
                        </View>
                      </View>
                      {isSelected && (
                        <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </Modal>

          {/* Help Modal */}
          <Modal
            visible={showHelpModal}
            animationType="fade"
            transparent={true}
            onRequestClose={() => setShowHelpModal(false)}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.helpSheetContent}>
                <View style={styles.sheetHandle} />
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.sheetTitle}>How Nia Works</Text>
                  <TouchableOpacity onPress={() => setShowHelpModal(false)}>
                    <Ionicons name="close" size={24} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.helpBulletRow}>
                  <Ionicons name="shield-checkmark-outline" size={24} color={colors.textPrimary} style={{ marginRight: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.helpBulletTitle}>Verified Accounts Only</Text>
                    <Text style={styles.helpBulletDesc}>
                      Phone OTP ensures every buyer and seller on Nia is a real, reachable person.
                    </Text>
                  </View>
                </View>

                <View style={styles.helpBulletRow}>
                  <Ionicons name="sparkles-outline" size={24} color={colors.textPrimary} style={{ marginRight: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.helpBulletTitle}>Smart Local Discovery</Text>
                    <Text style={styles.helpBulletDesc}>
                      Follow your favorite shops and discover products near your neighborhood in real time.
                    </Text>
                  </View>
                </View>

                <View style={styles.helpBulletRow}>
                  <Ionicons name="chatbubbles-outline" size={24} color={colors.textPrimary} style={{ marginRight: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.helpBulletTitle}>Direct Calls & Orders</Text>
                    <Text style={styles.helpBulletDesc}>
                      Contact merchants directly or post your own products in seconds.
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.blackPillButton, { marginTop: 18 }]}
                  onPress={() => setShowHelpModal(false)}
                >
                  <Text style={styles.blackPillButtonText}>Got it</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>
        </SafeAreaView>
      </TouchableWithoutFeedback>
    );
  }

  // =========================================================================
  // VIEW 3: SMS OTP VERIFICATION SCREEN
  // =========================================================================
  if (viewState === 'otp') {
    return (
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <SafeAreaView style={styles.whiteMobileContainer}>
          <StatusBar style={colors.statusBar} />

          <View style={styles.topHeaderBar}>
            <TouchableOpacity
              onPress={() => {
                triggerHaptic();
                setViewState('phone');
              }}
              style={styles.navBackButton}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                triggerHaptic();
                setShowHelpModal(true);
              }}
              style={styles.helpPillButton}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              activeOpacity={0.8}
            >
              <Text style={styles.helpPillText}>Help?</Text>
            </TouchableOpacity>
          </View>

          <KeyboardAvoidingView
            behavior="padding"
            style={styles.mobileBody}
          >
            <ScrollView
              contentContainerStyle={styles.mobileScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.mobileScreenTitle}>Enter code</Text>
              <Text style={styles.mobileScreenSubtitle}>
                We sent a verification code to your phone{'\n'}
                <Text style={styles.phoneHighlightText}>
                  {selectedCountry.code} {phone}
                </Text>
              </Text>

              <View style={styles.otpBoxesWrapper}>
                {otpDigits.map((digit, idx) => (
                  <TextInput
                    key={idx}
                    ref={(ref) => {
                      otpInputRefs.current[idx] = ref;
                    }}
                    style={[
                      styles.mobileOtpBox,
                      digit ? styles.mobileOtpBoxFilled : null,
                      activeOtpIndex === idx ? styles.mobileOtpBoxActive : null,
                    ]}
                    keyboardType="number-pad"
                    maxLength={1}
                    value={digit}
                    onChangeText={(text) => handleOtpChange(text, idx)}
                    onKeyPress={(e) => handleOtpKeyPress(e, idx)}
                    onFocus={() => setActiveOtpIndex(idx)}
                    selectTextOnFocus
                  />
                ))}
              </View>

              <View style={styles.resendCodeRow}>
                <Text style={styles.resendQuestionText}>
                  Didn’t receive any code?{' '}
                </Text>
                {canResend ? (
                  <TouchableOpacity onPress={handleSendOtp}>
                    <Text style={styles.resendLinkText}>Resend Code</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.resendTimerText}>
                    Resend in {resendTimer}s
                  </Text>
                )}
              </View>
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[
                  styles.blackPillButton,
                  (loading || otpDigits.join('').length < 6) && styles.buttonDisabled,
                ]}
                onPress={() => verifyCode()}
                disabled={loading || otpDigits.join('').length < 6}
                activeOpacity={0.88}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.blackPillButtonText}>Continue</Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </TouchableWithoutFeedback>
    );
  }

  // =========================================================================
  // VIEW 4: FULL-SCREEN 6-STEP INSTAGRAM-STYLE ACCOUNT CREATION FLOW
  // =========================================================================
  const minFollowsRequired = Math.min(3, suggestedAccounts.length);
  const canFinishFollowStep = selectedFollowIds.length >= minFollowsRequired;
  const remainingFollows = Math.max(0, minFollowsRequired - selectedFollowIds.length);
  const selectedMonthObj = MONTHS.find((m) => m.num === dobMonth) || MONTHS[0];

  const handleSetupBack = () => {
    triggerHaptic();
    if (setupStep > 1) {
      setSetupStep((prev) => (prev - 1) as any);
    } else {
      setViewState('phone');
    }
  };

  return (
    <SafeAreaView style={styles.whiteMobileContainer}>
      <StatusBar style={colors.statusBar} />

      {/* Top Header with Back & Step Counter */}
      <View style={styles.topHeaderBar}>
        <TouchableOpacity
          onPress={handleSetupBack}
          style={styles.navBackButton}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          disabled={savingProfile || finishingOnboarding}
        >
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.stepPillBadge}>
          <Text style={styles.stepPillBadgeText}>{setupStep} / 6</Text>
        </View>
      </View>

      {/* Slim 6-Step Progress Bar */}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${(setupStep / 6) * 100}%` }]} />
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        style={styles.mobileBody}
      >
        {/* ==================== STEP 1: FULL REAL NAME ==================== */}
        {setupStep === 1 && (
          <>
            <ScrollView
              contentContainerStyle={styles.mobileScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.mobileScreenTitle}>What's your name?</Text>
              <Text style={styles.mobileScreenSubtitle}>
                Add your real full name so friends, buyers, and merchants recognize you on Nia.
              </Text>

              <Text style={styles.inputFieldHeaderLabel}>Full Name</Text>
              <TextInput
                style={styles.setupTextInput}
                placeholder="e.g. Amina Hassan"
                placeholderTextColor={colors.textMuted}
                value={fullName}
                onChangeText={setFullName}
                autoCapitalize="words"
                autoFocus={true}
                returnKeyType="next"
              />
              <Text style={styles.phoneHelperText}>
                You can always update this later in Edit Profile.
              </Text>
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[styles.blackPillButton, fullName.trim().length < 2 && styles.buttonDisabled]}
                disabled={fullName.trim().length < 2}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setSetupStep(2);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.blackPillButtonText}>Next</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* ==================== STEP 2: DATE OF BIRTH ==================== */}
        {setupStep === 2 && (
          <>
            <ScrollView
              contentContainerStyle={styles.mobileScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.mobileScreenTitle}>What's your birthday?</Text>
              <Text style={styles.mobileScreenSubtitle}>
                Use your own birthday. This helps keep Nia safe and personalize your experience, and won't be shown publicly.
              </Text>

              <View style={styles.dobRow}>
                {/* Month Picker */}
                <View style={{ flex: 1.3 }}>
                  <Text style={styles.dobColLabel}>Month</Text>
                  <TouchableOpacity
                    style={styles.dobMonthBtn}
                    onPress={() => {
                      triggerHaptic();
                      Keyboard.dismiss();
                      setShowMonthPicker(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.dobMonthBtnText}>{selectedMonthObj.short}</Text>
                    <Ionicons name="chevron-down" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                {/* Day Input */}
                <View style={{ flex: 0.9 }}>
                  <Text style={styles.dobColLabel}>Day</Text>
                  <TextInput
                    style={styles.dobInput}
                    placeholder="DD"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={dobDay}
                    onChangeText={(t) => setDobDay(t.replace(/\D/g, ''))}
                  />
                </View>

                {/* Year Input */}
                <View style={{ flex: 1.2 }}>
                  <Text style={styles.dobColLabel}>Year</Text>
                  <TextInput
                    style={styles.dobInput}
                    placeholder="YYYY"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={4}
                    value={dobYear}
                    onChangeText={(t) => setDobYear(t.replace(/\D/g, ''))}
                  />
                </View>
              </View>

              {dobResult.valid && dobResult.age !== null && (
                <View style={styles.dobAgePill}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.success} style={{ marginRight: 6 }} />
                  <Text style={styles.dobAgePillText}>
                    {selectedMonthObj.full} {dobDay}, {dobYear} · {dobResult.age} years old
                  </Text>
                </View>
              )}

              {dobResult.error && (
                <Text style={styles.dobErrorText}>{dobResult.error}</Text>
              )}
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[styles.blackPillButton, !dobResult.valid && styles.buttonDisabled]}
                disabled={!dobResult.valid}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setSetupStep(3);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.blackPillButtonText}>Next</Text>
              </TouchableOpacity>
            </View>

            {/* Month Selection Sheet */}
            <Modal
              visible={showMonthPicker}
              transparent
              animationType="fade"
              onRequestClose={() => setShowMonthPicker(false)}
            >
              <TouchableWithoutFeedback onPress={() => setShowMonthPicker(false)}>
                <View style={styles.modalBackdrop}>
                  <TouchableWithoutFeedback>
                    <View style={styles.countrySheetContent}>
                      <View style={styles.sheetHandle} />
                      <View style={styles.modalHeaderRow}>
                        <Text style={styles.sheetTitle}>Select Month</Text>
                        <TouchableOpacity onPress={() => setShowMonthPicker(false)}>
                          <Ionicons name="close" size={22} color={colors.textPrimary} />
                        </TouchableOpacity>
                      </View>
                      <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                        {MONTHS.map((m) => {
                          const isSel = dobMonth === m.num;
                          return (
                            <TouchableOpacity
                              key={m.num}
                              style={[styles.countryRowOption, isSel && styles.countryRowOptionActive]}
                              onPress={() => {
                                triggerHaptic();
                                setDobMonth(m.num);
                                setShowMonthPicker(false);
                              }}
                              activeOpacity={0.75}
                            >
                              <Text style={styles.countryRowName}>{m.full}</Text>
                              {isSel && (
                                <Ionicons name="checkmark-circle" size={20} color={colors.textPrimary} />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  </TouchableWithoutFeedback>
                </View>
              </TouchableWithoutFeedback>
            </Modal>
          </>
        )}

        {/* ==================== STEP 3: GENDER ==================== */}
        {setupStep === 3 && (
          <>
            <ScrollView
              contentContainerStyle={styles.mobileScroll}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.mobileScreenTitle}>What's your gender?</Text>
              <Text style={styles.mobileScreenSubtitle}>
                This helps tailor fashion, lifestyle, and product recommendations for you.
              </Text>

              <View style={{ gap: 12 }}>
                {GENDER_OPTIONS.map((opt) => {
                  const isSel = gender === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.genderCard, isSel && styles.genderCardSelected]}
                      onPress={() => {
                        triggerHaptic();
                        setGender(opt.id);
                      }}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.genderIconCircle, isSel && styles.genderIconCircleSelected]}>
                        <Ionicons
                          name={opt.icon}
                          size={20}
                          color={isSel ? colors.primaryText : colors.textPrimary}
                        />
                      </View>
                      <Text style={styles.genderCardLabel}>{opt.label}</Text>
                      <View style={[styles.radioOuter, isSel && styles.radioOuterSelected]}>
                        {isSel && <View style={styles.radioInner} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[styles.blackPillButton, !gender && styles.buttonDisabled]}
                disabled={!gender}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setSetupStep(4);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.blackPillButtonText}>Next</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* ==================== STEP 4: VERIFIED LOCATION ==================== */}
        {setupStep === 4 && (
          <>
            <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 12 }}>
              <Text style={styles.mobileScreenTitle}>Where are you located?</Text>
              <Text style={styles.mobileScreenSubtitle}>
                Choose your neighborhood or hub so we can show nearby goods and sellers first.
              </Text>

              <View style={styles.locSearchWrap}>
                <Ionicons name="search" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.locSearchInput}
                  placeholder="Search area, ward or city..."
                  placeholderTextColor={colors.textMuted}
                  value={locationSearch}
                  onChangeText={handleLocationSearchChange}
                />
                {locationSearch.length > 0 && (
                  <TouchableOpacity onPress={() => handleLocationSearchChange('')}>
                    <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>

              {Boolean(location) && (
                <View style={styles.selectedLocChip}>
                  <Ionicons name="location-sharp" size={14} color={colors.primaryText} />
                  <Text style={styles.selectedLocChipText} numberOfLines={1}>
                    {location}
                  </Text>
                </View>
              )}

              {isLoadingLocations ? (
                <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.textPrimary} />
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: 16 }}
                >
                  {dbLocations.map((loc) => {
                    const label = formatLocationLabel(loc);
                    const isSel = location.toLowerCase() === label.toLowerCase();
                    const sub = [loc.ward, loc.district, loc.region].filter(Boolean).join(' • ');
                    return (
                      <TouchableOpacity
                        key={loc.id}
                        style={[styles.locRow, isSel && styles.locRowSelected]}
                        onPress={() => {
                          triggerHaptic();
                          setLocation(label);
                        }}
                        activeOpacity={0.75}
                      >
                        <View style={[styles.locIconWrap, isSel && styles.locIconWrapSelected]}>
                          <Ionicons
                            name="location-sharp"
                            size={14}
                            color={isSel ? colors.primaryText : colors.textPrimary}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={styles.locRowName} numberOfLines={1}>{loc.name}</Text>
                            {loc.is_popular_hub && (
                              <View style={styles.hubBadge}>
                                <Text style={styles.hubBadgeText}>HUB</Text>
                              </View>
                            )}
                          </View>
                          {Boolean(sub) && (
                            <Text style={styles.locRowSub} numberOfLines={1}>{sub}</Text>
                          )}
                        </View>
                        <Ionicons
                          name={isSel ? 'checkmark-circle' : 'ellipse-outline'}
                          size={21}
                          color={isSel ? colors.textPrimary : colors.border}
                        />
                      </TouchableOpacity>
                    );
                  })}

                  {dbLocations.length === 0 && locationSearch.trim().length >= 2 && (
                    <TouchableOpacity
                      style={styles.locRow}
                      onPress={() => {
                        triggerHaptic();
                        setLocation(locationSearch.trim());
                      }}
                    >
                      <Ionicons name="add-circle-outline" size={20} color={colors.textPrimary} style={{ marginRight: 10 }} />
                      <Text style={styles.locRowName}>Use "{locationSearch.trim()}"</Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              )}
            </View>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[styles.blackPillButton, !location.trim() && styles.buttonDisabled]}
                disabled={!location.trim()}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setSetupStep(5);
                }}
                activeOpacity={0.88}
              >
                <Text style={styles.blackPillButtonText}>Next</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* ==================== STEP 5: PROFILE PHOTO ==================== */}
        {setupStep === 5 && (
          <>
            <ScrollView
              contentContainerStyle={[styles.mobileScroll, { alignItems: 'center' }]}
              showsVerticalScrollIndicator={false}
            >
              <View style={{ width: '100%' }}>
                <Text style={styles.mobileScreenTitle}>Add a profile picture</Text>
                <Text style={styles.mobileScreenSubtitle}>
                  Add a photo so people know it's really you. Your profile picture is visible across Nia.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.setupAvatarCircle}
                onPress={handlePickFromGallery}
                activeOpacity={0.85}
              >
                {avatarUri ? (
                  <Image source={{ uri: avatarUri }} style={styles.setupAvatarImg} contentFit="cover" />
                ) : (
                  <DefaultUserAvatar size={128} backgroundColor="transparent" />
                )}
                <View style={styles.setupAvatarCamBadge}>
                  <Ionicons name="camera" size={18} color={colors.primaryText} />
                </View>
              </TouchableOpacity>

              <Text style={styles.setupAvatarPreviewName}>{fullName.trim()}</Text>
              <Text style={styles.setupAvatarPreviewLoc}>{location}</Text>

              <View style={styles.photoActionRow}>
                <TouchableOpacity
                  style={styles.photoOptionBtn}
                  onPress={handlePickFromGallery}
                  activeOpacity={0.8}
                >
                  <Ionicons name="images-outline" size={18} color={colors.textPrimary} style={{ marginRight: 7 }} />
                  <Text style={styles.photoOptionBtnText}>Gallery</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.photoOptionBtn}
                  onPress={handleTakePhoto}
                  activeOpacity={0.8}
                >
                  <Ionicons name="camera-outline" size={18} color={colors.textPrimary} style={{ marginRight: 7 }} />
                  <Text style={styles.photoOptionBtnText}>Camera</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[styles.blackPillButton, savingProfile && styles.buttonDisabled]}
                disabled={savingProfile}
                onPress={() => handleSaveProfileAndContinueToFollow(false)}
                activeOpacity={0.88}
              >
                {savingProfile ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.blackPillButtonText}>
                    {avatarUri ? 'Continue' : 'Continue without photo'}
                  </Text>
                )}
              </TouchableOpacity>

              {!avatarUri && !savingProfile && (
                <TouchableOpacity
                  style={styles.skipTextBtn}
                  onPress={() => handleSaveProfileAndContinueToFollow(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.skipTextBtnLabel}>Skip for now</Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}

        {/* ==================== STEP 6: FOLLOW AT LEAST 3 REAL ACCOUNTS ==================== */}
        {setupStep === 6 && (
          <>
            <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 10 }}>
              <Text style={styles.mobileScreenTitle}>Follow people to start</Text>
              <Text style={styles.mobileScreenSubtitle}>
                Follow at least {minFollowsRequired} accounts to personalize your feed and start browsing goods.
              </Text>

              {/* Privacy-First Find From Contacts Banner */}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: colors.cardBg,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  marginBottom: 14,
                }}
                onPress={handleSyncContactsOnboarding}
                disabled={isSyncingOnboardingContacts}
                activeOpacity={0.82}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: colors.surfaceElevated,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 12,
                    }}
                  >
                    <Ionicons
                      name={onboardingContactsSynced ? 'checkmark-circle' : 'people-outline'}
                      size={20}
                      color={onboardingContactsSynced ? '#16A34A' : colors.textPrimary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.textPrimary }}>
                      {onboardingContactsSynced
                        ? contactMatchIds.length > 0
                          ? `${contactMatchIds.length} contacts found on NIA`
                          : 'Contacts synced'
                        : 'Find people from your contacts'}
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }} numberOfLines={1}>
                      {onboardingContactsSynced
                        ? 'Your contacts appear first below'
                        : 'See friends & local sellers you already know'}
                    </Text>
                  </View>
                </View>

                {isSyncingOnboardingContacts ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <View
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: onboardingContactsSynced ? colors.surfaceElevated : colors.primaryBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: onboardingContactsSynced ? colors.textSecondary : colors.primaryText,
                      }}
                    >
                      {onboardingContactsSynced ? 'Refresh' : 'Sync'}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              {loadingSuggestions ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator size="large" color={colors.textPrimary} />
                  <Text style={[styles.phoneHelperText, { marginTop: 12 }]}>
                    Finding active accounts near you...
                  </Text>
                </View>
              ) : suggestedAccounts.length === 0 ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 }}>
                  <Ionicons name="people-outline" size={44} color={colors.textMuted} />
                  <Text style={[styles.mobileScreenSubtitle, { textAlign: 'center', marginTop: 12 }]}>
                    You're all set! Tap below to start exploring the Nia marketplace.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: 20 }}
                >
                  {suggestedAccounts.map((acc) => {
                    const isFollowing = selectedFollowIds.includes(acc.id);
                    const isContact = contactMatchIds.includes(acc.id);
                    return (
                      <View key={acc.id} style={styles.suggestRow}>
                        {acc.avatar_url ? (
                          <Image
                            source={{ uri: acc.avatar_url }}
                            style={styles.suggestAvatar}
                            contentFit="cover"
                          />
                        ) : (
                          <DefaultUserAvatar size={48} style={{ marginRight: 12 }} />
                        )}

                        <View style={{ flex: 1, marginRight: 10 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={styles.suggestName} numberOfLines={1}>
                              {acc.full_name || 'Nia Member'}
                            </Text>
                            {Boolean(acc.is_verified) && (
                              <Image
                                source={require('../../assets/black-badge.png')}
                                style={{ width: 14, height: 14, marginLeft: 4 }}
                                contentFit="contain"
                                tintColor={colors.logoTint}
                              />
                            )}
                          </View>
                          <Text style={styles.suggestMeta} numberOfLines={1}>
                            {isContact ? 'In your contacts' : acc.location || 'Tanzania'}
                            {Number(acc.followers_count || 0) > 0
                              ? ` · ${Number(acc.followers_count).toLocaleString()} followers`
                              : ''}
                          </Text>
                        </View>

                        <TouchableOpacity
                          style={[
                            styles.suggestFollowBtn,
                            isFollowing && styles.suggestFollowBtnActive,
                          ]}
                          onPress={() => handleToggleSuggestedFollow(acc.id)}
                          activeOpacity={0.82}
                        >
                          <Text
                            style={[
                              styles.suggestFollowBtnText,
                              isFollowing && styles.suggestFollowBtnTextActive,
                            ]}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            <View style={styles.bottomButtonContainer}>
              <TouchableOpacity
                style={[
                  styles.blackPillButton,
                  (!canFinishFollowStep || finishingOnboarding) && styles.buttonDisabled,
                ]}
                disabled={!canFinishFollowStep || finishingOnboarding}
                onPress={handleFinishOnboarding}
                activeOpacity={0.88}
              >
                {finishingOnboarding ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : canFinishFollowStep ? (
                  <Text style={styles.blackPillButtonText}>Start Browsing</Text>
                ) : (
                  <Text style={styles.blackPillButtonText}>
                    Follow {remainingFollows} more ({selectedFollowIds.length}/{minFollowsRequired})
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    whiteOnboardingContainer: {
      flex: 1,
      backgroundColor: colors.bg,
      justifyContent: 'space-between',
    },
    heroImageWrapper: {
      flex: 1,
      width: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: 12,
      paddingHorizontal: 12,
    },
    heroImage: {
      width: '100%',
      height: '100%',
      maxHeight: SCREEN_HEIGHT * 0.52,
    },
    bottomGradientWrapper: {
      width: '100%',
      paddingTop: 28,
    },
    onboardingBottomArea: {
      paddingHorizontal: 24,
      paddingBottom: Platform.OS === 'ios' ? 24 : 32,
    },
    onboardingTextGroup: {
      marginBottom: 24,
    },
    onboardingHeading: {
      fontSize: 32,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.5,
      marginBottom: 10,
    },
    onboardingSubheading: {
      fontSize: 15,
      color: colors.textSecondary,
      lineHeight: 22,
      fontWeight: '500',
    },
    termsLinerText: {
      fontSize: 11.5,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: 14,
      lineHeight: 16,
    },
    termsLinerLink: {
      color: colors.textPrimary,
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
    termsModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSubtle,
    },
    termsModalTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    whiteMobileContainer: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    topHeaderBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    navBackButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    helpPillButton: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 16,
    },
    helpPillText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    stepPillBadge: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: 12,
    },
    stepPillBadgeText: {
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
    mobileBody: {
      flex: 1,
      justifyContent: 'space-between',
    },
    mobileScroll: {
      paddingHorizontal: 24,
      paddingTop: 14,
      paddingBottom: 24,
    },
    mobileScreenTitle: {
      fontSize: 27,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.5,
      marginBottom: 8,
    },
    mobileScreenSubtitle: {
      fontSize: 14.5,
      color: colors.textSecondary,
      lineHeight: 21,
      marginBottom: 26,
    },
    inputFieldHeaderLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 8,
    },
    phoneInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 12,
    },
    countryPickerButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      height: 54,
      paddingHorizontal: 14,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    countryFlagText: {
      fontSize: 22,
    },
    phoneNumberBox: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      height: 54,
      paddingHorizontal: 14,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    phoneCodePrefix: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
      marginRight: 8,
    },
    phoneTextInput: {
      flex: 1,
      fontSize: 16,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    phoneHelperText: {
      fontSize: 12.5,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    phoneHighlightText: {
      fontWeight: '800',
      color: colors.textPrimary,
    },
    otpBoxesWrapper: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 24,
    },
    mobileOtpBox: {
      flex: 1,
      height: 56,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.inputBg,
      textAlign: 'center',
      fontSize: 22,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    mobileOtpBoxFilled: {
      borderColor: colors.outlineStroke,
      backgroundColor: colors.surfaceElevated,
    },
    mobileOtpBoxActive: {
      borderColor: colors.outlineStroke,
      borderWidth: 2,
    },
    resendCodeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    resendQuestionText: {
      fontSize: 13.5,
      color: colors.textSecondary,
    },
    resendLinkText: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textPrimary,
      textDecorationLine: 'underline',
    },
    resendTimerText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    bottomButtonContainer: {
      paddingHorizontal: 24,
      paddingTop: 10,
      paddingBottom: Platform.OS === 'ios' ? 18 : 24,
      backgroundColor: colors.bg,
    },
    blackPillButton: {
      width: '100%',
      height: 54,
      borderRadius: 27,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    blackPillButtonText: {
      color: colors.primaryText,
      fontSize: 16,
      fontWeight: '800',
    },
    buttonDisabled: {
      opacity: 0.42,
    },
    // Modals (Country & Help)
    modalBackdrop: {
      flex: 1,
      backgroundColor: colors.backdrop,
      justifyContent: 'flex-end',
    },
    countrySheetContent: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 32,
    },
    helpSheetContent: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 22,
      paddingTop: 12,
      paddingBottom: 32,
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: 14,
    },
    modalHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    sheetTitle: {
      fontSize: 19,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sheetSubtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: 16,
      lineHeight: 19,
    },
    countryRowOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 13,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.cardBg,
      marginBottom: 8,
    },
    countryRowOptionActive: {
      borderColor: colors.outlineStroke,
      backgroundColor: colors.surface,
    },
    countryRowLeft: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    countryRowFlag: {
      fontSize: 22,
    },
    countryRowName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    countryRowCode: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    helpBulletRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: 16,
    },
    helpBulletTitle: {
      fontSize: 14.5,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    helpBulletDesc: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    // Step 1-6 Account Creation Styles
    setupTextInput: {
      height: 54,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
      paddingHorizontal: 16,
      fontSize: 16,
      fontWeight: '600',
      color: colors.textPrimary,
      marginBottom: 10,
    },
    dobRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 16,
    },
    dobColLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
      marginBottom: 6,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    dobMonthBtn: {
      height: 54,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    dobMonthBtnText: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    dobInput: {
      height: 54,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    dobAgePill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.successBg,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    dobAgePillText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.success,
    },
    dobErrorText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
      marginTop: 4,
    },
    genderCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.cardBg,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 15,
      gap: 12,
    },
    genderCardSelected: {
      borderColor: colors.outlineStroke,
      backgroundColor: colors.surfaceElevated,
    },
    genderIconCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    genderIconCircleSelected: {
      backgroundColor: colors.primaryBg,
    },
    genderCardLabel: {
      flex: 1,
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    radioOuter: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOuterSelected: {
      borderColor: colors.outlineStroke,
    },
    radioInner: {
      width: 11,
      height: 11,
      borderRadius: 5.5,
      backgroundColor: colors.primaryBg,
    },
    locSearchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 13,
      height: 48,
      marginBottom: 12,
    },
    locSearchInput: {
      flex: 1,
      fontSize: 15,
      fontWeight: '500',
      color: colors.textPrimary,
    },
    selectedLocChip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.primaryBg,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      gap: 6,
      marginBottom: 12,
    },
    selectedLocChipText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    locRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
      gap: 11,
      borderRadius: 12,
    },
    locRowSelected: {
      backgroundColor: colors.surface,
    },
    locIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    locIconWrapSelected: {
      backgroundColor: colors.primaryBg,
    },
    locRowName: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    locRowSub: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 1,
    },
    hubBadge: {
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: 5,
    },
    hubBadgeText: {
      fontSize: 9,
      fontWeight: '800',
      color: colors.textSecondary,
    },
    setupAvatarCircle: {
      width: 132,
      height: 132,
      borderRadius: 66,
      backgroundColor: colors.surface,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 10,
      marginBottom: 16,
      position: 'relative',
    },
    setupAvatarImg: {
      width: '100%',
      height: '100%',
      borderRadius: 66,
    },
    setupAvatarEmpty: {
      width: '100%',
      height: '100%',
      borderRadius: 66,
      alignItems: 'center',
      justifyContent: 'center',
    },
    setupAvatarCamBadge: {
      position: 'absolute',
      bottom: 2,
      right: 2,
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.primaryBg,
      borderWidth: 3,
      borderColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    setupAvatarPreviewName: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    setupAvatarPreviewLoc: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 2,
      marginBottom: 22,
    },
    photoActionRow: {
      flexDirection: 'row',
      gap: 12,
      width: '100%',
    },
    photoOptionBtn: {
      flex: 1,
      height: 46,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1.2,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    photoOptionBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    skipTextBtn: {
      alignItems: 'center',
      paddingTop: 12,
      paddingBottom: 2,
    },
    skipTextBtnLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    // Step 6: Suggested Accounts
    suggestRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    suggestAvatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.surface,
      marginRight: 12,
    },
    suggestAvatarPlaceholder: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    suggestAvatarInitial: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.primaryText,
    },
    suggestName: {
      fontSize: 14.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    suggestMeta: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 2,
    },
    suggestFollowBtn: {
      minWidth: 92,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    suggestFollowBtnActive: {
      backgroundColor: colors.secondaryBg,
      borderWidth: 1.4,
      borderColor: colors.border,
    },
    suggestFollowBtnText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primaryText,
    },
    suggestFollowBtnTextActive: {
      color: colors.textPrimary,
    },
  });
