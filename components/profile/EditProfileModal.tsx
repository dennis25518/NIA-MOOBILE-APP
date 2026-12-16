import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../../lib/core/supabase';
import { sanitizeDisplayName, sanitizePlainText } from '../../lib/core/textNormalize';
import { uploadSellerAvatar } from '../../lib/media/sellerStorage';
import { CANONICAL_CATEGORIES } from '../../lib/commerce/taxonomy';
import { SellerProfile, SupabaseLocationItem } from '../../types/marketplace';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const PROFILE_CATEGORY_OPTIONS: string[] = [
  ...CANONICAL_CATEGORIES.map((c) => c.label),
  'General Store',
  'Personal / Shopper',
];

interface EditProfileModalProps {
  visible: boolean;
  onClose: () => void;
  currentSeller: SellerProfile | null;
  onProfileUpdated: (updatedSeller: SellerProfile) => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  visible,
  onClose,
  currentSeller,
  onProfileUpdated,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const [editFullName, setEditFullName] = useState(currentSeller?.full_name || '');
  const [editCategory, setEditCategory] = useState(currentSeller?.category || '');
  const [editBio, setEditBio] = useState(currentSeller?.bio || '');
  const [editPhone, setEditPhone] = useState(currentSeller?.phone || '');
  const [editLocation, setEditLocation] = useState(currentSeller?.location || '');
  const [editAvatarUri, setEditAvatarUri] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  // Location Autocomplete
  const [locationSuggestions, setLocationSuggestions] = useState<SupabaseLocationItem[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  const [isMounted, setIsMounted] = useState(visible);
  const slideAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isDirty = Boolean(
    currentSeller &&
      (editFullName.trim() !== (currentSeller.full_name || '').trim() ||
        editCategory.trim() !== (currentSeller.category || '').trim() ||
        editBio.trim() !== (currentSeller.bio || '').trim() ||
        editPhone.trim() !== (currentSeller.phone || '').trim() ||
        editLocation.trim() !== (currentSeller.location || '').trim() ||
        Boolean(editAvatarUri))
  );

  const handleRequestClose = () => {
    triggerHaptic();
    if (showCategoryPicker) {
      setShowCategoryPicker(false);
      return;
    }
    if (showDiscardDialog) {
      setShowDiscardDialog(false);
      return;
    }
    if (isDirty) {
      setShowDiscardDialog(true);
    } else {
      Keyboard.dismiss();
      onClose();
    }
  };

  const handleRequestCloseRef = useRef(handleRequestClose);
  handleRequestCloseRef.current = handleRequestClose;
  const showCategoryPickerRef = useRef(showCategoryPicker);
  showCategoryPickerRef.current = showCategoryPicker;
  const showDiscardDialogRef = useRef(showDiscardDialog);
  showDiscardDialogRef.current = showDiscardDialog;
  const isSavingProfileRef = useRef(isSavingProfile);
  isSavingProfileRef.current = isSavingProfile;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    if (visible) {
      setIsMounted(true);
      slideAnim.stopAnimation();
      slideAnim.setValue(0);
      Animated.timing(slideAnim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (isMounted) {
      Keyboard.dismiss();
      slideAnim.stopAnimation();
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          setShowCategoryPicker(false);
          setShowDiscardDialog(false);
        }
      });
    }
  }, [visible, slideAnim, isMounted]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleRequestCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !showCategoryPickerRef.current &&
        !showDiscardDialogRef.current &&
        !isSavingProfileRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        slideAnim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          if (isDirtyRef.current) {
            Animated.timing(slideAnim, {
              toValue: 1,
              duration: 160,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start();
            setShowDiscardDialog(true);
            return;
          }
          Keyboard.dismiss();
          try {
            void triggerHaptic();
          } catch {}
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              setShowCategoryPicker(false);
              setShowDiscardDialog(false);
              onCloseRef.current();
            }
          });
        } else {
          Animated.timing(slideAnim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(slideAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  useEffect(() => {
    if (visible && currentSeller) {
      setEditFullName(currentSeller.full_name || '');
      setEditCategory(currentSeller.category || '');
      setEditBio(currentSeller.bio || '');
      setEditPhone(currentSeller.phone || '');
      setEditLocation(currentSeller.location || '');
      setEditAvatarUri(null);
      setLocationSuggestions([]);
      setShowCategoryPicker(false);
      setShowDiscardDialog(false);
    }
  }, [visible, currentSeller]);

  const handlePickEditAvatar = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Camera roll permissions are required to change your avatar.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets[0]?.uri) {
        triggerHaptic();
        setEditAvatarUri(result.assets[0].uri);
      }
    } catch (err) {
      console.warn('Avatar pick error:', err);
    }
  };

  const handleLocationInputChange = async (text: string) => {
    setEditLocation(text);
    if (!text.trim() || text.length < 2) {
      setLocationSuggestions([]);
      return;
    }

    setIsSearchingLocation(true);
    try {
      const { data } = await supabase
        .from('locations')
        .select('id, name, ward, district, region, is_popular_hub')
        .or(`name.ilike.%${text}%,ward.ilike.%${text}%,district.ilike.%${text}%`)
        .limit(5);

      if (data) {
        setLocationSuggestions(data);
      }
    } catch {
      // Ignore location fetch error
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
    setEditLocation(formatted);
    setLocationSuggestions([]);
  };

  const handleSaveProfile = async () => {
    if (!currentSeller?.id) return;
    triggerHaptic();
    setIsSavingProfile(true);

    try {
      let finalAvatarUrl = currentSeller.avatar_url;

      if (editAvatarUri) {
        setIsUploadingAvatar(true);
        const uploaded = await uploadSellerAvatar(editAvatarUri, currentSeller.id);
        if (uploaded?.url) {
          finalAvatarUrl = uploaded.url;
        }
        setIsUploadingAvatar(false);
      }

      const updates = {
        full_name: sanitizeDisplayName(editFullName),
        category: editCategory.trim() || null,
        bio: sanitizePlainText(editBio) || null,
        phone: editPhone.trim(),
        location: editLocation.trim(),
        avatar_url: finalAvatarUrl,
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('sellers')
        .update(updates)
        .eq('id', currentSeller.id)
        .select()
        .single();

      if (error) throw error;

      onProfileUpdated(data || { ...currentSeller, ...updates });
      onClose();
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not save profile changes.');
    } finally {
      setIsSavingProfile(false);
      setIsUploadingAvatar(false);
    }
  };

  if (!isMounted) return null;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, { opacity: slideAnim }]}
      />
      <Animated.View
        {...edgeSwipeResponder.panHandlers}
        style={[
          styles.pageContainer,
          {
            transform: [
              {
                translateX: slideAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [SCREEN_WIDTH, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.editProfileContainer}>
          <StatusBar style={colors.statusBar} />

        {/* Sticky Header Bar with Safe Notch Inset */}
        <View
          style={[
            styles.editProfileHeaderBar,
            {
              paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 36),
              paddingBottom: 12,
            },
          ]}
        >
          <TouchableOpacity
            onPress={handleRequestClose}
            style={styles.editProfileHeaderCancelBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.editProfileHeaderCancelText}>Cancel</Text>
          </TouchableOpacity>

          <Text style={styles.editProfileHeaderTitle}>Edit profile</Text>

          <TouchableOpacity
            onPress={handleSaveProfile}
            disabled={isSavingProfile}
            style={styles.editProfileHeaderDoneBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            {isSavingProfile ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <Text style={styles.editProfileHeaderDoneText}>Save</Text>
            )}
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1 }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.editProfileScrollContent, { paddingBottom: 160 }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {/* Top: Avatar Image & Edit Photo Link */}
            <View style={styles.editProfileAvatarSection}>
              <TouchableOpacity
                style={styles.editProfileAvatarCircle}
                onPress={handlePickEditAvatar}
                activeOpacity={0.85}
              >
                {editAvatarUri || currentSeller?.avatar_url ? (
                  <Image
                    source={{ uri: editAvatarUri || currentSeller?.avatar_url }}
                    style={styles.editProfileAvatarImage}
                    contentFit="cover"
                  />
                ) : (
                  <DefaultUserAvatar size={88} />
                )}

                {isUploadingAvatar && (
                  <View style={styles.editProfileAvatarLoadingOverlay}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.editProfileChangePhotoLink}
                onPress={handlePickEditAvatar}
                disabled={isUploadingAvatar}
                activeOpacity={0.7}
              >
                <Ionicons name="camera" size={15} color={colors.textPrimary} style={{ marginRight: 6 }} />
                <Text style={styles.editProfileChangePhotoText}>
                  {isUploadingAvatar ? 'Uploading photo...' : 'Change profile photo'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Inputs */}
            <View style={styles.editProfileInputsContainer}>
              {/* 1. Full Name */}
              <View style={styles.editProfileFieldGroup}>
                <Text style={styles.editProfileFieldLabel}>Full Name</Text>
                <View style={styles.editProfileInputWrap}>
                  <Ionicons name="person-outline" size={18} color="#64748B" style={styles.editProfileInputIcon} />
                  <TextInput
                    style={styles.editProfileInput}
                    value={editFullName}
                    onChangeText={setEditFullName}
                    placeholder="e.g. Isdory Walter Denis"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              {/* 2. Store Category */}
              <View style={styles.editProfileFieldGroup}>
                <Text style={styles.editProfileFieldLabel}>Category</Text>
                <TouchableOpacity
                  style={styles.editProfileInputWrap}
                  onPress={() => {
                    triggerHaptic();
                    setShowCategoryPicker(true);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="pricetag-outline" size={18} color="#64748B" style={styles.editProfileInputIcon} />
                  <Text
                    style={[
                      styles.editProfileInput,
                      !editCategory && { color: '#94A3B8', fontWeight: '500' },
                    ]}
                    numberOfLines={1}
                  >
                    {editCategory || 'Select category (optional)'}
                  </Text>
                  {Boolean(editCategory) && (
                    <TouchableOpacity
                      onPress={() => {
                        triggerHaptic();
                        setEditCategory('');
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={{ marginRight: 6 }}
                    >
                      <Ionicons name="close-circle" size={17} color="#94A3B8" />
                    </TouchableOpacity>
                  )}
                  <Ionicons name="chevron-down" size={18} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* 3. Bio */}
              <View style={styles.editProfileFieldGroup}>
                <View style={styles.editProfileLabelRow}>
                  <Text style={[styles.editProfileFieldLabel, { marginBottom: 0 }]}>Bio</Text>
                  <Text style={styles.editProfileCharCounter}>{editBio.length}/150</Text>
                </View>
                <View style={styles.editProfileBioWrap}>
                  <TextInput
                    style={styles.editProfileBioInput}
                    value={editBio}
                    onChangeText={setEditBio}
                    placeholder="Tell buyers what you sell, warranty, or delivery details..."
                    placeholderTextColor="#94A3B8"
                    multiline
                    maxLength={150}
                    textAlignVertical="top"
                  />
                </View>
              </View>

              {/* 4. Phone Number */}
              <View style={styles.editProfileFieldGroup}>
                <Text style={styles.editProfileFieldLabel}>Phone Number</Text>
                <View style={styles.editProfileInputWrap}>
                  <Ionicons name="call-outline" size={18} color="#64748B" style={styles.editProfileInputIcon} />
                  <TextInput
                    style={styles.editProfileInput}
                    value={editPhone}
                    onChangeText={setEditPhone}
                    placeholder="e.g. +255 625 997 791"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                  />
                </View>
              </View>

              {/* 3. Location with Database Autocomplete */}
              <View style={styles.editProfileFieldGroup}>
                <Text style={styles.editProfileFieldLabel}>Location</Text>
                <View style={styles.editProfileInputWrap}>
                  <Ionicons name="location-outline" size={18} color="#64748B" style={styles.editProfileInputIcon} />
                  <TextInput
                    style={styles.editProfileInput}
                    value={editLocation}
                    onChangeText={handleLocationInputChange}
                    placeholder="e.g. Mongo la Ndege, Ukonga"
                    placeholderTextColor="#94A3B8"
                  />
                  {isSearchingLocation && (
                    <ActivityIndicator size="small" color={colors.textPrimary} style={{ marginLeft: 6 }} />
                  )}
                  {Boolean(editLocation) && !isSearchingLocation && (
                    <TouchableOpacity
                      onPress={() => {
                        setEditLocation('');
                        setLocationSuggestions([]);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="close-circle" size={17} color="#94A3B8" />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Autocomplete Dropdown List */}
                {locationSuggestions.length > 0 && (
                  <View style={styles.locationSuggestionsContainer}>
                    {locationSuggestions.map((loc) => {
                      const secondDetail =
                        loc.ward && loc.ward.toLowerCase() !== loc.name.toLowerCase()
                          ? loc.ward
                          : loc.district || loc.region || '';
                      const formatted = secondDetail ? `${loc.name}, ${secondDetail}` : loc.name;

                      return (
                        <TouchableOpacity
                          key={loc.id}
                          style={styles.locationSuggestionItem}
                          onPress={() => handleSelectLocationSuggestion(loc)}
                          activeOpacity={0.7}
                        >
                          <View style={styles.locationSuggestionIconCircle}>
                            <Ionicons name="location-sharp" size={13} color={colors.textPrimary} />
                          </View>
                          <View style={{ flex: 1, marginLeft: 10 }}>
                            <Text style={styles.locationSuggestionTitle} numberOfLines={1}>
                              {formatted}
                            </Text>
                            <Text style={styles.locationSuggestionSub} numberOfLines={1}>
                              {[loc.ward, loc.district, loc.region].filter(Boolean).join(' • ')}
                            </Text>
                          </View>
                          <Ionicons name="arrow-up-circle-outline" size={18} color="#94A3B8" />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        <CenteredConfirmDialog
          inline={true}
          visible={showDiscardDialog}
          title="Discard changes?"
          message="If you leave now, your unsaved profile changes will be lost."
          iconName="trash-outline"
          iconColor="#EF4444"
          cancelText="Cancel"
          confirmText="Discard"
          isDestructive={true}
          onCancel={() => setShowDiscardDialog(false)}
          onConfirm={() => {
            setShowDiscardDialog(false);
            onClose();
          }}
        />

        {/* Inline Category Picker Overlay */}
        {showCategoryPicker && (
          <View style={styles.categoryPickerBackdrop}>
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={() => setShowCategoryPicker(false)}
            />
            <View
              style={[
                styles.categoryPickerSheet,
                { paddingBottom: Math.max(insets.bottom + 14, 24) },
              ]}
            >
              <View style={styles.categoryPickerHeader}>
                <Text style={styles.categoryPickerTitle}>Select Category</Text>
                <TouchableOpacity
                  onPress={() => setShowCategoryPicker(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
                <TouchableOpacity
                  style={styles.categoryOptionRow}
                  onPress={() => {
                    triggerHaptic();
                    setEditCategory('');
                    setShowCategoryPicker(false);
                  }}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.categoryOptionText,
                      !editCategory && styles.categoryOptionTextActive,
                    ]}
                  >
                    None (Hide category)
                  </Text>
                  {!editCategory && (
                    <Ionicons name="checkmark" size={18} color={colors.textPrimary} />
                  )}
                </TouchableOpacity>

                {PROFILE_CATEGORY_OPTIONS.map((cat) => {
                  const selected = editCategory === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={styles.categoryOptionRow}
                      onPress={() => {
                        triggerHaptic();
                        setEditCategory(cat);
                        setShowCategoryPicker(false);
                      }}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.categoryOptionText,
                          selected && styles.categoryOptionTextActive,
                        ]}
                      >
                        {cat}
                      </Text>
                      {selected && (
                        <Ionicons name="checkmark" size={18} color={colors.textPrimary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}
        </View>
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 275,
    elevation: 275,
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
  },
  editProfileContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  editProfileHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  editProfileHeaderCancelBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  editProfileHeaderCancelText: {
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  editProfileHeaderTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  editProfileHeaderDoneBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  editProfileHeaderDoneText: {
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  editProfileScrollContent: {
    paddingTop: 24,
    paddingHorizontal: 20,
  },
  editProfileAvatarSection: {
    alignItems: 'center',
    marginBottom: 28,
  },
  editProfileAvatarCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  editProfileAvatarImage: {
    width: '100%',
    height: '100%',
  },
  editProfileAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryBg,
  },
  editProfileAvatarInitial: {
    color: colors.primaryText,
    fontSize: 32,
    fontWeight: '800',
  },
  editProfileAvatarLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editProfileChangePhotoLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  editProfileChangePhotoText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  editProfileInputsContainer: {
    gap: 16,
  },
  editProfileFieldGroup: {
    marginBottom: 4,
  },
  editProfileFieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  editProfileInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 14,
    height: 50,
  },
  editProfileInputIcon: {
    marginRight: 10,
  },
  editProfileInput: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  editProfileLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  editProfileCharCounter: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  editProfileBioWrap: {
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 88,
  },
  editProfileBioInput: {
    fontSize: 14.5,
    color: colors.textPrimary,
    fontWeight: '500',
    lineHeight: 20,
    minHeight: 66,
  },
  categoryPickerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
    zIndex: 50,
  },
  categoryPickerSheet: {
    backgroundColor: colors.cardBg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 18,
    paddingHorizontal: 18,
  },
  categoryPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginBottom: 6,
  },
  categoryPickerTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  categoryOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  categoryOptionText: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  categoryOptionTextActive: {
    fontWeight: '800',
    color: colors.textPrimary,
  },
  locationSuggestionsContainer: {
    marginTop: 6,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  locationSuggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  locationSuggestionIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationSuggestionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationSuggestionSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
});
