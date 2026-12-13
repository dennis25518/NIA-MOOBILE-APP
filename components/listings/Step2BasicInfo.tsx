import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Dimensions,
  Platform,
  ActivityIndicator,
  FlatList,
  Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../lib/core/supabase';
import {
  CANONICAL_CATEGORIES,
  MainCategoryItem,
  SubcategoryItem,
} from '../../lib/commerce/taxonomy';
import { PostFlowPickerModal } from './PostFlowPickerModal';
import { MusicTrack } from '../../lib/media/musicService';
import { MusicPickerModal } from '../feed/MusicPickerModal';
import { StoryVideoLayer } from '../feed/StoryVideoLayer';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export interface SupabaseLocationItem {
  id: string;
  name: string;
  ward?: string | null;
  district?: string | null;
  region?: string | null;
  is_popular_hub?: boolean | null;
}

interface Step2BasicInfoProps {
  selectedPhotos: string[];
  selectedVideoUri?: string | null;
  title: string;
  setTitle: (title: string) => void;
  selectedCategory: MainCategoryItem | null;
  setSelectedCategory: (cat: MainCategoryItem | null) => void;
  selectedSubcategory: SubcategoryItem | null;
  setSelectedSubcategory: (sub: SubcategoryItem | null) => void;
  location: string;
  setLocation: (loc: string) => void;
  selectedMusicTrack: MusicTrack | null;
  setSelectedMusicTrack: (track: MusicTrack | null) => void;
  onBack: () => void;
  onCancel: () => void;
  onNext: () => void;
}

export const Step2BasicInfo: React.FC<Step2BasicInfoProps> = ({
  selectedPhotos,
  selectedVideoUri = null,
  title,
  setTitle,
  selectedCategory,
  setSelectedCategory,
  selectedSubcategory,
  setSelectedSubcategory,
  location,
  setLocation,
  selectedMusicTrack,
  setSelectedMusicTrack,
  onBack,
  onCancel,
  onNext,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const stage2ScrollRef = useRef<any>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number>(0);
  const [showCategoryPicker, setShowCategoryPicker] = useState<boolean>(false);
  const [showLocationPicker, setShowLocationPicker] = useState<boolean>(false);
  const [showMusicPicker, setShowMusicPicker] = useState<boolean>(false);
  const [locationSearch, setLocationSearch] = useState<string>('');
  const [dbLocations, setDbLocations] = useState<SupabaseLocationItem[]>([]);
  const [isLoadingLocations, setIsLoadingLocations] = useState<boolean>(false);
  const locationSearchTimeoutRef = useRef<any>(null);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const getTitlePlaceholder = () => {
    if (!selectedCategory) return 'e.g. iPhone 16 Pro Max 256GB or Toyota Harrier';
    if (selectedCategory.id === 'electronics_technology') return 'e.g. iPhone 16 Pro Max 256GB Desert Titanium';
    if (selectedCategory.id === 'vehicles') return 'e.g. Toyota Harrier 2020 Pearl White';
    if (selectedCategory.id === 'home_furniture') return 'e.g. L-Shape 6 Seater Fabric Sofa';
    if (selectedCategory.id === 'property') return 'e.g. 3 Bedroom Modern Apartment in Masaki';
    if (selectedCategory.id === 'fashion') return 'e.g. Nike Air Jordan 4 Retro Sneakers';
    return 'e.g. Product Name, Model, Key Specs';
  };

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
    } catch (err) {
      console.warn('Failed to load initial locations:', err);
    } finally {
      setIsLoadingLocations(false);
    }
  };

  useEffect(() => {
    if (showLocationPicker) {
      setLocationSearch('');
      fetchDefaultLocations();
    }
  }, [showLocationPicker]);

  const handleLocationSearchChange = (text: string) => {
    setLocationSearch(text);
    if (locationSearchTimeoutRef.current) {
      clearTimeout(locationSearchTimeoutRef.current);
    }

    const trimmed = text.trim();
    if (!trimmed) {
      fetchDefaultLocations();
      return;
    }

    setIsLoadingLocations(true);
    locationSearchTimeoutRef.current = setTimeout(async () => {
      try {
        const queryClean = trimmed.replace(/[%_,]/g, ' ').trim();
        const { data, error } = await supabase
          .from('locations')
          .select('id, name, ward, district, region, is_popular_hub')
          .eq('is_active', true)
          .or(`name.ilike.%${queryClean}%,ward.ilike.%${queryClean}%,district.ilike.%${queryClean}%,region.ilike.%${queryClean}%`)
          .limit(30);

        if (!error && data) {
          setDbLocations(data);
        } else {
          setDbLocations([]);
        }
      } catch (err) {
        console.warn('Location search error:', err);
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

  const renderCategoryPickerModal = () => (
    <PostFlowPickerModal
      visible={showCategoryPicker}
      onClose={() => setShowCategoryPicker(false)}
      title="Choose Category"
      subtitle="Select matching taxonomy"
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {CANONICAL_CATEGORIES.map((mainCat) => {
          const isCatSelected = selectedCategory?.id === mainCat.id;

          return (
            <View key={mainCat.id} style={styles.catGroupWrap}>
              <TouchableOpacity
                style={[styles.catMainRow, isCatSelected && styles.catMainRowSelected]}
                onPress={() => {
                  triggerHaptic();
                  if (isCatSelected) {
                    setSelectedCategory(null);
                    setSelectedSubcategory(null);
                  } else {
                    setSelectedCategory(mainCat);
                    setSelectedSubcategory(null);
                  }
                }}
              >
                <Ionicons name={mainCat.icon as any} size={20} color={colors.textPrimary} style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.catMainLabel}>{mainCat.label}</Text>
                  <Text style={styles.catMainSwahili}>{mainCat.swahiliLabel}</Text>
                </View>
                <Ionicons
                  name={isCatSelected ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>

              {/* Subcategories Cascade */}
              {isCatSelected && (
                <View style={styles.subCatCascadeBox}>
                  {mainCat.subcategories.map((sub) => {
                    const isSubSelected = selectedSubcategory?.id === sub.id;

                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.subCatCard, isSubSelected && styles.subCatCardSelected]}
                        onPress={() => {
                          triggerHaptic();
                          setSelectedSubcategory(sub);
                          setShowCategoryPicker(false);
                        }}
                        activeOpacity={0.75}
                      >
                        <View style={styles.subCatLeftGroup}>
                          <View style={[styles.subCatIconWrap, isSubSelected && styles.subCatIconWrapSelected]}>
                            <Ionicons
                              name={(sub.icon as any) || 'pricetag-outline'}
                              size={16}
                              color={isSubSelected ? colors.primaryText : colors.textSecondary}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.subCatLabel, isSubSelected && styles.subCatLabelSelected]}>
                              {sub.label}
                            </Text>
                            {sub.swahiliLabel && (
                              <Text style={styles.subCatSwahili}>{sub.swahiliLabel}</Text>
                            )}
                          </View>
                        </View>
                        <Ionicons
                          name={isSubSelected ? 'checkmark-circle' : 'chevron-forward'}
                          size={18}
                          color={isSubSelected ? colors.textPrimary : colors.textMuted}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </PostFlowPickerModal>
  );

  const renderLocationPickerModal = () => (
    <PostFlowPickerModal
      visible={showLocationPicker}
      onClose={() => setShowLocationPicker(false)}
      title="Select Location"
      subtitle="Verified commercial hubs from NIA database"
      searchable
      searchValue={locationSearch}
      onSearchChange={handleLocationSearchChange}
      searchPlaceholder="Search area, ward or district..."
      isLoading={isLoadingLocations}
    >
      <FlatList
        data={dbLocations}
        keyExtractor={(item) => item.id}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 30 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !isLoadingLocations ? (
            <View style={styles.locationEmptyWrap}>
              <Ionicons name="location-outline" size={32} color="#94A3B8" style={{ marginBottom: 8 }} />
              <Text style={styles.locationEmptyText}>
                {locationSearch.trim()
                  ? `No locations found matching "${locationSearch}"`
                  : 'No locations available in database'}
              </Text>
              {locationSearch.trim().length > 0 && (
                <TouchableOpacity
                  style={styles.customLocationBtn}
                  onPress={() => {
                    triggerHaptic();
                    setLocation(locationSearch.trim());
                    setShowLocationPicker(false);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.textPrimary} style={{ marginRight: 6 }} />
                  <Text style={styles.customLocationBtnText}>
                    Use "{locationSearch.trim()}" as custom location
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const formatted = formatLocationLabel(item);
          const isSelected =
            location.toLowerCase() === formatted.toLowerCase() ||
            location.toLowerCase() === item.name.toLowerCase();
          const subDetail = [item.ward, item.district, item.region].filter(Boolean).join(' • ');

          return (
            <TouchableOpacity
              style={[styles.locationOptionRow, isSelected && styles.locationOptionRowSelected]}
              onPress={() => {
                triggerHaptic();
                setLocation(formatted);
                setShowLocationPicker(false);
              }}
              activeOpacity={0.7}
            >
              <View style={[styles.locationOptionIconWrap, isSelected && styles.locationOptionIconWrapSelected]}>
                <Ionicons
                  name="location-sharp"
                  size={15}
                  color={isSelected ? colors.primaryText : colors.textPrimary}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[styles.locationOptionText, isSelected && styles.locationOptionTextSelected]}>
                    {item.name}
                  </Text>
                  {item.is_popular_hub && (
                    <View style={styles.popularHubBadge}>
                      <Text style={styles.popularHubBadgeText}>HUB</Text>
                    </View>
                  )}
                </View>
                {subDetail ? (
                  <Text style={styles.locationOptionSubText} numberOfLines={1}>
                    {subDetail}
                  </Text>
                ) : null}
              </View>
              {isSelected && (
                <Ionicons name="checkmark-circle" size={20} color={colors.textPrimary} style={{ marginLeft: 8 }} />
              )}
            </TouchableOpacity>
          );
        }}
      />
    </PostFlowPickerModal>
  );

  return (
    <View style={styles.stageContainer}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
      >
        <ScrollView
          ref={stage2ScrollRef}
          contentContainerStyle={[styles.stage2ScrollContainer, { paddingBottom: 40 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={false}
        >
          {/* HERO IMAGES / VIDEO AT THE TOP */}
          <View style={styles.stage2HeroWrap}>
            {selectedVideoUri && selectedPhotos.length === 0 ? (
              <StoryVideoLayer
                uri={selectedVideoUri}
                style={styles.stage2HeroImage}
                paused={false}
                muted={false}
                loop={true}
              />
            ) : selectedPhotos.length > 1 ? (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                  setActivePhotoIndex(idx);
                }}
                style={styles.stage2HeroScroll}
              >
                {selectedPhotos.map((uri, idx) => (
                  <Image
                    key={idx}
                    source={{ uri }}
                    style={styles.stage2HeroImage}
                    contentFit="cover"
                  />
                ))}
              </ScrollView>
            ) : (
              <Image
                source={{ uri: selectedPhotos[0] }}
                style={styles.stage2HeroImage}
                contentFit="cover"
              />
            )}

            {/* TOP OVERLAY ON TOP OF IMAGES */}
            <View
              style={[
                styles.stage2HeroTopOverlay,
                { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 20) },
              ]}
            >
              <TouchableOpacity
                style={styles.stage2HeroBackBtn}
                onPress={() => {
                  triggerHaptic();
                  onBack();
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
              </TouchableOpacity>

              <View style={styles.stage2HeroCounterBadge}>
                <Text style={styles.stage2HeroCounterText}>
                  {selectedVideoUri && selectedPhotos.length === 0
                    ? 'VIDEO'
                    : `${activePhotoIndex + 1}/${selectedPhotos.length}`}
                </Text>
              </View>
            </View>
          </View>

          {/* FORM DETAILS */}
          <View style={styles.stage2FormBody}>
            {/* 1. Title Input */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.inputLabel}>
                  Product Title <Text style={{ color: '#EF4444' }}>*</Text>
                </Text>
                <Text style={styles.charCountText}>{title.length}/70</Text>
              </View>
              <TextInput
                style={styles.textInput}
                placeholder={getTitlePlaceholder()}
                placeholderTextColor="#94A3B8"
                value={title}
                onChangeText={(t) => setTitle(t.slice(0, 70))}
                maxLength={70}
                returnKeyType="done"
              />
            </View>

            {/* 2. Category Picker */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>
                Category <Text style={{ color: '#EF4444' }}>*</Text>
              </Text>
              <TouchableOpacity
                style={styles.pickerSelectorBox}
                onPress={() => {
                  triggerHaptic();
                  setShowCategoryPicker(true);
                }}
                activeOpacity={0.8}
              >
                <View style={{ flex: 1 }}>
                  {selectedCategory ? (
                    <View>
                      <Text style={styles.pickerValueCategory}>{selectedCategory.label}</Text>
                      <Text style={styles.pickerValueSubcategory}>
                        {selectedSubcategory ? `Subcategory: ${selectedSubcategory.label}` : 'Select a Subcategory...'}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.pickerPlaceholderText}>Select Category</Text>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* 3. Soundtrack */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.inputLabel}>Soundtrack</Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.pickerSelectorBox,
                  selectedMusicTrack && styles.pickerSelectorBoxSelected,
                ]}
                onPress={() => {
                  triggerHaptic();
                  setShowMusicPicker(true);
                }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name={selectedMusicTrack ? 'musical-notes' : 'musical-note-outline'}
                  size={20}
                  color={selectedMusicTrack ? colors.textPrimary : colors.textSecondary}
                  style={{ marginRight: 8 }}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.pickerValueCategory,
                      selectedMusicTrack && { color: colors.textPrimary, fontWeight: '700' },
                    ]}
                    numberOfLines={1}
                  >
                    {selectedMusicTrack
                      ? `${selectedMusicTrack.artist} • ${selectedMusicTrack.title}`
                      : 'Add music'}
                  </Text>
                  {selectedMusicTrack?.startTimeSec !== undefined && (
                    <Text style={styles.pickerValueSubcategory}>
                      Start at {selectedMusicTrack.startTimeSec}s • {selectedMusicTrack.clipDurationSec || 15}s clip
                    </Text>
                  )}
                </View>
                {selectedMusicTrack ? (
                  <TouchableOpacity
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      setSelectedMusicTrack(null);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close-circle" size={20} color="#94A3B8" />
                  </TouchableOpacity>
                ) : (
                  <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
                )}
              </TouchableOpacity>
            </View>

            {/* 4. Location Picker */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>
                Location <Text style={{ color: '#EF4444' }}>*</Text>
              </Text>
              <TouchableOpacity
                style={styles.pickerSelectorBox}
                onPress={() => {
                  triggerHaptic();
                  setShowLocationPicker(true);
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="location-outline" size={20} color={colors.textPrimary} style={{ marginRight: 8 }} />
                <Text style={[styles.pickerValueCategory, { flex: 1 }]}>
                  {location || 'Select Location'}
                </Text>
                <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* BOTTOM TWO BUTTONS: Cancel (Left) and Next (Right) */}
            <View style={styles.stage2BottomBtnRow}>
              <TouchableOpacity
                style={styles.stage2CancelBtn}
                onPress={onCancel}
                activeOpacity={0.8}
              >
                <Text style={styles.stage2CancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.stage2NextBtn}
                onPress={onNext}
                activeOpacity={0.88}
              >
                <Text style={styles.stage2NextBtnText}>Next</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* MODAL: CATEGORY & SUBCATEGORY SELECTOR */}
      {renderCategoryPickerModal()}

      {/* MODAL: LOCATION SELECTOR */}
      {renderLocationPickerModal()}

      {/* MODAL: INSTAGRAM-STYLE MUSIC PICKER */}
      <MusicPickerModal
        visible={showMusicPicker}
        onClose={() => setShowMusicPicker(false)}
        selectedTrack={selectedMusicTrack}
        onSelectTrack={setSelectedMusicTrack}
        heroImageUri={selectedPhotos[0]}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  stageContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  stage2ScrollContainer: {
    flexGrow: 1,
    backgroundColor: colors.bg,
  },
  stage2HeroWrap: {
    width: SCREEN_WIDTH,
    height: Math.round(SCREEN_HEIGHT * 0.50),
    backgroundColor: '#000000',
    position: 'relative',
    overflow: 'hidden',
  },
  stage2HeroScroll: {
    width: SCREEN_WIDTH,
    height: '100%',
  },
  stage2HeroImage: {
    width: SCREEN_WIDTH,
    height: '100%',
  },
  stage2HeroTopOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  stage2HeroBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage2HeroCounterBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  stage2HeroCounterText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  stage2HeroBottomOverlay: {
    position: 'absolute',
    bottom: 12,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    zIndex: 10,
  },
  musicSelectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    maxWidth: SCREEN_WIDTH - 32,
  },
  musicSelectPillActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.outlineStroke,
    borderWidth: 1.5,
  },
  musicSelectPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  musicSelectPillTextActive: {
    color: colors.primaryText,
  },
  stage2HeroDotsWrap: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    zIndex: 10,
  },
  stage2HeroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  stage2HeroDotActive: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  stage2FormBody: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    backgroundColor: colors.bg,
    marginTop: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    gap: 18,
  },
  inputGroup: {
    marginBottom: 4,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  charCountText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  textInput: {
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  pickerSelectorBox: {
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickerPlaceholderText: {
    fontSize: 14,
    color: colors.textMuted,
  },
  pickerValueCategory: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  pickerValueSubcategory: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  pickerSelectorBoxSelected: {
    borderColor: colors.outlineStroke,
    borderWidth: 1.5,
    backgroundColor: colors.surfaceElevated,
  },
  optionalBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    backgroundColor: colors.surface,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  stage2BottomBtnRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    paddingBottom: 10,
  },
  stage2CancelBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: colors.secondaryBg,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage2CancelBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  stage2NextBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage2NextBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primaryText,
  },
  sheetModalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
  },
  sheetKeyboardWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.backdrop,
  },
  sheetContainer: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    maxHeight: Math.round(SCREEN_HEIGHT * 0.80),
  },
  optionSheetContainer: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 18,
    maxHeight: Math.round(SCREEN_HEIGHT * 0.72),
    marginTop: 50,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  sheetSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sheetCloseBtn: {
    padding: 4,
  },
  sheetSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  sheetSearchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  catGroupWrap: {
    marginBottom: 8,
  },
  catMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  catMainRowSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  catMainLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  catMainSwahili: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  subCatCascadeBox: {
    paddingLeft: 20,
    paddingTop: 8,
    gap: 6,
  },
  subCatCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  subCatCardSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  subCatLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  subCatIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  subCatIconWrapSelected: {
    backgroundColor: colors.primaryBg,
  },
  subCatLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  subCatLabelSelected: {
    color: colors.textPrimary,
  },
  subCatSwahili: {
    fontSize: 10.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  locationEmptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  locationEmptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  customLocationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  customLocationBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  locationOptionRowSelected: {
    backgroundColor: colors.surface,
  },
  locationOptionIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationOptionIconWrapSelected: {
    backgroundColor: colors.primaryBg,
  },
  locationOptionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationOptionTextSelected: {
    color: colors.textPrimary,
  },
  popularHubBadge: {
    marginLeft: 6,
    backgroundColor: 'rgba(2, 132, 199, 0.16)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  popularHubBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#38BDF8',
  },
  locationOptionSubText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
