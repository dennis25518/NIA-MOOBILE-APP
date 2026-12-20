import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Dimensions,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../lib/core/supabase';
import { uploadListingPhoto } from '../../lib/media/sellerStorage';
import { uploadMediaToR2, inferVideoMimeType } from '../../lib/media/r2UploadService';
import { compressVideoForUpload, generateVideoThumbnail } from '../../lib/media/videoCompression';
import { enqueueUploadJob } from '../../lib/media/uploadQueue';
import { clampMediaRatio, setCachedMediaRatio } from '../../lib/media/mediaRatioCache';
import { sanitizeListingTitle, sanitizeListingText } from '../../lib/core/textNormalize';
import {
  MainCategoryItem,
  SubcategoryItem,
  SUBCATEGORY_FIELDS_MAP,
  DEFAULT_DYNAMIC_FIELDS,
  CONDITION_OPTIONS,
  DynamicFieldDef,
  REAL_COLORS,
  STORAGE_OPTIONS,
  RAM_OPTIONS,
  APPLE_BATTERY_HEALTH_OPTIONS,
  ANDROID_BATTERY_OPTIONS,
  SCREEN_SIZE_OPTIONS,
} from '../../lib/commerce/taxonomy';
import { PostFlowPickerModal } from './PostFlowPickerModal';
import { MusicTrack } from '../../lib/media/musicService';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { notifyFollowersNewPost } from '../../lib/notifications/pushService';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

interface Step3DynamicSpecsProps {
  selectedPhotos: string[];
  selectedVideoUri?: string | null;
  title: string;
  selectedCategory: MainCategoryItem | null;
  selectedSubcategory: SubcategoryItem | null;
  location: string;
  seller: any;
  selectedMusicTrack?: MusicTrack | null;
  onPostCreated: (newListing: any) => void;
  onBack: () => void;
  onClose: () => void;
  // Edit Mode support (reuses the exact Post Flow UI pixel-for-pixel)
  editMode?: boolean;
  initialListing?: any;
  onSaveEdit?: (payload: any) => Promise<boolean> | void;
  onDeleteListing?: () => void;
}

export const Step3DynamicSpecs: React.FC<Step3DynamicSpecsProps> = ({
  selectedPhotos,
  selectedVideoUri = null,
  title,
  selectedCategory,
  selectedSubcategory,
  location,
  seller,
  selectedMusicTrack,
  onPostCreated,
  onBack,
  onClose,
  editMode = false,
  initialListing = null,
  onSaveEdit,
  onDeleteListing,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const [condition, setCondition] = useState<string>(initialListing?.condition || 'used_good');
  const [priceTzs, setPriceTzs] = useState<string>(
    initialListing ? String(initialListing.price_tzs ?? initialListing.price ?? '').replace(/[^0-9]/g, '') : ''
  );
  const [isNegotiable, setIsNegotiable] = useState<boolean>(
    initialListing?.is_negotiable !== undefined
      ? Boolean(initialListing.is_negotiable)
      : initialListing?.attributes?.is_negotiable !== undefined
      ? Boolean(initialListing.attributes.is_negotiable)
      : true
  );
  const [description, setDescription] = useState<string>(initialListing?.description || '');
  const [listingStatus, setListingStatus] = useState<'active' | 'sold'>(
    initialListing?.status === 'sold' ? 'sold' : 'active'
  );
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [attributes, setAttributes] = useState<Record<string, any>>(() => {
    if (initialListing?.attributes && typeof initialListing.attributes === 'object') {
      const copy = { ...initialListing.attributes };
      delete copy.music_track;
      return copy;
    }
    return {};
  });
  const [showConditionPicker, setShowConditionPicker] = useState<boolean>(false);
  const [activeSelectField, setActiveSelectField] = useState<DynamicFieldDef | null>(null);
  const [activeOptionBrowser, setActiveOptionBrowser] = useState<{
    fieldKey: string;
    fieldLabel: string;
    options: string[];
  } | null>(null);
  const [optionBrowserSearch, setOptionBrowserSearch] = useState<string>('');
  const [dbFields, setDbFields] = useState<any[]>([]);
  const [dbOptions, setDbOptions] = useState<Record<string, string[]>>({});
  const [isLoadingTaxonomy, setIsLoadingTaxonomy] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgressText, setUploadProgressText] = useState<string>('');

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (!selectedSubcategory?.id) {
      setDbFields([]);
      setDbOptions({});
      return;
    }

    let isMounted = true;
    setIsLoadingTaxonomy(true);

    Promise.all([
      supabase
        .from('subcategory_attribute_configs')
        .select('attribute_key, label, placeholder, is_required')
        .eq('subcategory_id', selectedSubcategory.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('catalog_attribute_options')
        .select('attribute_key, parent_value, value, is_popular')
        .eq('subcategory_id', selectedSubcategory.id)
        .eq('is_active', true)
        .order('is_popular', { ascending: false })
        .order('sort_order', { ascending: true }),
    ])
      .then(([configsRes, optionsRes]) => {
        if (!isMounted) return;

        if (configsRes.data && configsRes.data.length > 0) {
          setDbFields(configsRes.data);
        } else {
          setDbFields([]);
        }

        if (optionsRes.data && optionsRes.data.length > 0) {
          const grouped: Record<string, string[]> = {};
          optionsRes.data.forEach((row: any) => {
            const key = row.parent_value
              ? `${row.attribute_key}::${row.parent_value.toLowerCase().trim()}`
              : row.attribute_key;
            if (!grouped[key]) grouped[key] = [];
            if (!grouped[key].includes(row.value)) {
              grouped[key].push(row.value);
            }
          });
          setDbOptions(grouped);
        } else {
          setDbOptions({});
        }
      })
      .catch((err) => {
        console.warn('Error loading dynamic taxonomy from Supabase:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoadingTaxonomy(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedSubcategory?.id]);

  const activeFields: DynamicFieldDef[] = useMemo(() => {
    if (!selectedSubcategory) return DEFAULT_DYNAMIC_FIELDS;

    if (dbFields.length > 0) {
      return dbFields.map((f) => ({
        key: f.attribute_key,
        label: f.label || f.attribute_key,
        placeholder: f.placeholder || `Enter ${f.label || f.attribute_key}`,
        required: f.is_required,
        type: 'text' as const,
      }));
    }

    return SUBCATEGORY_FIELDS_MAP[selectedSubcategory.id] || DEFAULT_DYNAMIC_FIELDS;
  }, [selectedSubcategory, dbFields]);

  const brandLower = String(attributes.brand || attributes.make || '').toLowerCase();
  const modelLower = String(attributes.model || '').toLowerCase();
  const isApple = brandLower.includes('apple') || modelLower.includes('iphone') || modelLower.includes('ipad');

  const getFieldSuggestions = (fieldKey: string): string[] => {
    const currentBrand = String(attributes.brand || attributes.make || '').toLowerCase().trim();

    if (currentBrand) {
      const parentKey = `${fieldKey}::${currentBrand}`;
      if (dbOptions[parentKey] && dbOptions[parentKey].length > 0) {
        return dbOptions[parentKey];
      }
      const matchingKey = Object.keys(dbOptions).find((k) =>
        k.startsWith(`${fieldKey}::`) && (currentBrand.includes(k.split('::')[1]) || k.split('::')[1].includes(currentBrand))
      );
      if (matchingKey && dbOptions[matchingKey]) {
        return dbOptions[matchingKey];
      }
    }

    if (dbOptions[fieldKey] && dbOptions[fieldKey].length > 0) {
      return dbOptions[fieldKey];
    }

    if (fieldKey === 'color') {
      return REAL_COLORS;
    }
    if (fieldKey === 'storage_gb') {
      return STORAGE_OPTIONS;
    }
    if (fieldKey === 'ram_gb') {
      return RAM_OPTIONS;
    }
    if (fieldKey === 'battery_mah' || fieldKey === 'battery_health') {
      return isApple ? APPLE_BATTERY_HEALTH_OPTIONS : ANDROID_BATTERY_OPTIONS;
    }
    if (fieldKey === 'screen_size_in') {
      return SCREEN_SIZE_OPTIONS;
    }

    return [];
  };

  const getDynamicFieldLabel = (field: DynamicFieldDef) => {
    if (field.key === 'battery_mah') {
      return isApple ? 'Battery Health (%)' : 'Battery Capacity (mAh)';
    }
    return field.label;
  };

  const getDynamicFieldPlaceholder = (field: DynamicFieldDef) => {
    if (field.key === 'battery_mah') {
      return isApple ? 'Select battery health e.g. 85%' : 'Select capacity e.g. 5000 mAh';
    }
    return field.placeholder;
  };

  const handlePublishListing = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

    const cleanPrice = parseFloat(priceTzs.replace(/[^0-9.]/g, ''));
    if (!cleanPrice || isNaN(cleanPrice)) {
      Alert.alert('Invalid Price', 'Please enter a valid price in TZS.');
      return;
    }

    if (editMode && onSaveEdit) {
      setIsSubmitting(true);
      setUploadProgressText('Saving changes...');
      try {
        const uploadedImageUrls: string[] = [];
        let primaryMediaDims: { width: number; height: number } | null = null;
        for (let i = 0; i < selectedPhotos.length; i++) {
          const uri = selectedPhotos[i];
          if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
            uploadedImageUrls.push(uri);
          } else {
            setUploadProgressText(`Uploading photo ${i + 1} of ${selectedPhotos.length}...`);
            const uploadRes = await uploadListingPhoto(uri, seller?.id);
            if (uploadRes?.url) {
              uploadedImageUrls.push(uploadRes.url);
              if (i === 0 && uploadRes.width && uploadRes.height) {
                primaryMediaDims = { width: uploadRes.width, height: uploadRes.height };
              }
            }
          }
        }
        if (uploadedImageUrls.length === 0) {
          uploadedImageUrls.push(
            'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp'
          );
        }

        const mergedAttributes: any = {
          ...(attributes || {}),
          is_negotiable: isNegotiable,
          price_type: isNegotiable ? 'negotiable' : 'fixed',
        };
        if (primaryMediaDims) {
          const isVideoEdit = Boolean(initialListing?.media_type === 'video' && initialListing?.video_url);
          const clampedRatio = clampMediaRatio(primaryMediaDims.width, primaryMediaDims.height, isVideoEdit);
          if (clampedRatio != null) {
            mergedAttributes.media_aspect_ratio = Number(clampedRatio.toFixed(3));
            setCachedMediaRatio(uploadedImageUrls[0], clampedRatio);
          }
        }
        if (selectedMusicTrack) {
          mergedAttributes.music_track = selectedMusicTrack;
        } else {
          delete mergedAttributes.music_track;
        }

        setUploadProgressText('Saving changes...');
        const ok = await onSaveEdit({
          title: sanitizeListingTitle(title, ''),
          price_tzs: cleanPrice,
          description: sanitizeListingText(description),
          location: location.trim() || 'Dar es Salaam, Tanzania',
          status: listingStatus,
          images: uploadedImageUrls,
          category: selectedCategory?.id || initialListing?.category || 'other',
          subcategory: selectedSubcategory?.id || initialListing?.subcategory || null,
          condition: condition || 'used_good',
          is_negotiable: isNegotiable,
          attributes: mergedAttributes,
          music_track: selectedMusicTrack || null,
        });
        if (ok !== false) {
          onClose();
        }
      } catch (err: any) {
        Alert.alert('Save Failed', err.message || 'Could not save listing changes.');
      } finally {
        setIsSubmitting(false);
        setUploadProgressText('');
      }
      return;
    }

    const snapVideoUri = selectedVideoUri;
    const snapPhotos = [...selectedPhotos];
    const snapTitle = title;
    const snapNegotiable = isNegotiable;
    const snapCategory = selectedCategory;
    const snapSubcategory = selectedSubcategory;
    const snapCondition = condition;
    const snapDescription = description;
    const snapLocation = location;
    const snapAttributes = { ...(attributes || {}) };
    const snapMusic = selectedMusicTrack;
    const snapSeller = seller;
    const snapOnPostCreated = onPostCreated;

    enqueueUploadJob({
      type: 'listing',
      title: snapTitle.trim() || 'New Listing',
      initialStage: snapVideoUri ? 'Preparing product video...' : 'Uploading listing photos...',
      thumbnailUri: snapPhotos[0] || null,
      doneStage: 'Post live in feed!',
      runner: async ({ setStage, setProgress }) => {
        const uploadedImageUrls: string[] = [];
        let uploadedVideoUrl: string | null = null;
        let uploadedThumbnailUrl: string | null = null;
        let primaryMediaDims: { width: number; height: number } | null = null;

        if (snapVideoUri) {
          setStage('Optimizing video...');
          const optimizedVideoUri = await compressVideoForUpload(snapVideoUri, {
            maxSize: 720,
            onProgress: (p) => {
              setStage(`Optimizing video ${Math.round(p * 100)}%...`);
              setProgress(Math.round(p * 40));
            },
          });

          setStage('Uploading product video...');
          const { contentType, fileExt } = inferVideoMimeType(optimizedVideoUri);
          uploadedVideoUrl = await uploadMediaToR2({
            localUri: optimizedVideoUri,
            folder: 'videos',
            contentType,
            fileExt,
            maxSizeBytes: 60 * 1024 * 1024,
            onProgress: (pct) => {
              setStage(`Uploading video ${pct}%...`);
              setProgress(40 + Math.round(pct * 0.38));
            },
          });
        }

        for (let i = 0; i < snapPhotos.length; i++) {
          const uri = snapPhotos[i];
          if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
            uploadedImageUrls.push(uri);
          } else {
            setStage(`Uploading photo ${i + 1} of ${snapPhotos.length}...`);
            const uploadRes = await uploadListingPhoto(uri, snapSeller?.id);
            if (uploadRes?.url) {
              uploadedImageUrls.push(uploadRes.url);
              if (i === 0 && uploadRes.width && uploadRes.height) {
                primaryMediaDims = { width: uploadRes.width, height: uploadRes.height };
              }
            }
          }
          const base = snapVideoUri ? 78 : 15;
          const span = snapVideoUri ? 12 : 70;
          setProgress(base + Math.round(((i + 1) / Math.max(1, snapPhotos.length)) * span));
        }

        if (uploadedVideoUrl && uploadedImageUrls.length === 0) {
          setStage('Creating video thumbnail...');
          setProgress(86);
          const localThumbUri = await generateVideoThumbnail(snapVideoUri!);
          if (localThumbUri) {
            const thumbRes = await uploadListingPhoto(localThumbUri, snapSeller?.id);
            if (thumbRes?.url && /^https?:\/\//i.test(thumbRes.url)) {
              uploadedThumbnailUrl = thumbRes.url;
              uploadedImageUrls.push(uploadedThumbnailUrl);
              if (!primaryMediaDims && thumbRes.width && thumbRes.height) {
                primaryMediaDims = { width: thumbRes.width, height: thumbRes.height };
              }
            }
          }
        }

        if (!uploadedVideoUrl && uploadedImageUrls.length === 0) {
          uploadedImageUrls.push(
            'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp'
          );
        }

        const mergedAttributes: any = {
          ...snapAttributes,
          is_negotiable: snapNegotiable,
          price_type: snapNegotiable ? 'negotiable' : 'fixed',
        };
        const computedRatio = primaryMediaDims
          ? clampMediaRatio(primaryMediaDims.width, primaryMediaDims.height, Boolean(uploadedVideoUrl))
          : null;
        if (computedRatio != null) {
          mergedAttributes.media_aspect_ratio = Number(computedRatio.toFixed(3));
          setCachedMediaRatio(uploadedThumbnailUrl || uploadedImageUrls[0], computedRatio);
        }
        if (snapMusic) {
          mergedAttributes.music_track = snapMusic;
        } else {
          delete mergedAttributes.music_track;
        }

        setStage('Publishing listing to feed...');
        setProgress(94);

        const listingPayload: any = {
          seller_id: snapSeller?.id,
          title: sanitizeListingTitle(snapTitle, '').toUpperCase(),
          price_tzs: cleanPrice,
          price_type: snapNegotiable ? 'negotiable' : 'fixed',
          category: snapCategory?.id || 'other',
          subcategory: snapSubcategory?.id || null,
          condition: snapCondition || 'used_good',
          description: sanitizeListingText(snapDescription) || null,
          images: uploadedImageUrls,
          media_type: uploadedVideoUrl ? 'video' : 'image',
          video_url: uploadedVideoUrl || null,
          thumbnail_url: uploadedThumbnailUrl || uploadedImageUrls[0] || null,
          location: snapLocation.trim() || 'Dar es Salaam, Tanzania',
          status: 'active',
          attributes: mergedAttributes,
          views_count: 0,
          calls_count: 0,
          texts_count: 0,
          reports_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const { data: newListing, error: insertError } = await supabase
          .from('listings')
          .insert(listingPayload)
          .select('*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)')
          .single();

        if (insertError) throw insertError;

        if (newListing && snapMusic) {
          newListing.music_track = snapMusic;
        }

        triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
        snapOnPostCreated(newListing);

        if (newListing?.id && snapSeller?.id) {
          void notifyFollowersNewPost({
            seller: snapSeller,
            listingId: String(newListing.id),
            listingTitle: String(newListing.title || snapTitle.trim() || 'New listing'),
            listingImage: newListing.thumbnail_url || uploadedImageUrls[0] || null,
            priceTzs:
              typeof newListing.price_tzs === 'number'
                ? newListing.price_tzs
                : cleanPrice,
          });
        }
      },
    });

    onClose();
  };

  const renderConditionPickerModal = () => (
    <PostFlowPickerModal
      visible={showConditionPicker}
      onClose={() => setShowConditionPicker(false)}
      title="Item Condition"
      subtitle="Select the accurate state of your item"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingVertical: 12, paddingBottom: 30 }}
      >
        <TouchableOpacity
          style={[styles.conditionModalRow, !condition && styles.conditionModalRowSelected]}
          onPress={() => {
            triggerHaptic();
            setCondition('');
            setShowConditionPicker(false);
          }}
          activeOpacity={0.7}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.conditionModalTitle, !condition && styles.conditionModalTitleSelected]}>
              None
            </Text>
            <Text style={styles.conditionModalSub}>No specific condition</Text>
          </View>
          <Ionicons
            name={!condition ? 'radio-button-on' : 'radio-button-off'}
            size={20}
            color={!condition ? colors.textPrimary : colors.textMuted}
          />
        </TouchableOpacity>

        {CONDITION_OPTIONS.map((opt) => {
          const isSelected = condition === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.conditionModalRow, isSelected && styles.conditionModalRowSelected]}
              onPress={() => {
                triggerHaptic();
                setCondition(opt.key);
                setShowConditionPicker(false);
              }}
              activeOpacity={0.7}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.conditionModalTitle, isSelected && styles.conditionModalTitleSelected]}>
                  {opt.label}
                </Text>
                <Text style={styles.conditionModalSub}>{opt.sub}</Text>
              </View>
              <Ionicons
                name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={isSelected ? colors.textPrimary : colors.textMuted}
              />
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </PostFlowPickerModal>
  );

  const renderOptionBrowserModal = () => {
    if (!activeOptionBrowser) return null;

    const query = optionBrowserSearch.toLowerCase().trim();
    const filtered = activeOptionBrowser.options.filter((opt) =>
      opt.toLowerCase().includes(query)
    );
    const hasExactMatch = activeOptionBrowser.options.some(
      (opt) => opt.toLowerCase().trim() === query
    );
    const showCustomAction = query.length > 0 && !hasExactMatch;

    const handleSelectOption = (fieldKey: string, value: string) => {
      triggerHaptic();
      setAttributes((prev) => {
        const updated = { ...prev, [fieldKey]: value };
        if (fieldKey === 'brand' && prev.brand !== value) {
          delete updated.model;
        }
        return updated;
      });
      setActiveOptionBrowser(null);
    };

    return (
      <PostFlowPickerModal
        visible={!!activeOptionBrowser}
        onClose={() => setActiveOptionBrowser(null)}
        title={`Select ${activeOptionBrowser.fieldLabel}`}
        subtitle={`${activeOptionBrowser.options.length} options available`}
        searchable
        searchValue={optionBrowserSearch}
        onSearchChange={setOptionBrowserSearch}
        searchPlaceholder={`Search ${activeOptionBrowser.fieldLabel}...`}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 30 }}
        >
          {showCustomAction && (
            <TouchableOpacity
              style={styles.customOptionRow}
              onPress={() => handleSelectOption(activeOptionBrowser.fieldKey, optionBrowserSearch.trim())}
              activeOpacity={0.8}
            >
              <Ionicons name="add-circle" size={20} color={colors.textPrimary} style={{ marginRight: 10 }} />
              <Text style={styles.customOptionText}>
                Use "<Text style={{ fontWeight: '800' }}>{optionBrowserSearch.trim()}</Text>"
              </Text>
            </TouchableOpacity>
          )}

          {filtered.map((opt) => {
            const isSelected = attributes[activeOptionBrowser.fieldKey] === opt;
            return (
              <TouchableOpacity
                key={opt}
                style={[styles.locationOptionRow, isSelected && styles.locationOptionRowSelected]}
                onPress={() => handleSelectOption(activeOptionBrowser.fieldKey, opt)}
                activeOpacity={0.7}
              >
                <Text style={[styles.locationOptionText, isSelected && styles.locationOptionTextSelected]}>
                  {opt}
                </Text>
                {isSelected && (
                  <Ionicons name="checkmark-circle" size={20} color={colors.textPrimary} style={{ marginLeft: 'auto' }} />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </PostFlowPickerModal>
    );
  };

  const renderDynamicSelectModal = () => {
    if (!activeSelectField) return null;

    return (
      <PostFlowPickerModal
        visible={!!activeSelectField}
        onClose={() => setActiveSelectField(null)}
        title={`Select ${activeSelectField.label}`}
        subtitle="Choose an option below"
      >
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
          {(activeSelectField.options || []).map((opt) => {
            const isSelected = attributes[activeSelectField.key] === opt;
            return (
              <TouchableOpacity
                key={opt}
                style={[styles.locationOptionRow, isSelected && styles.locationOptionRowSelected]}
                onPress={() => {
                  triggerHaptic();
                  setAttributes((prev) => ({ ...prev, [activeSelectField.key]: opt }));
                  setActiveSelectField(null);
                }}
              >
                <Text style={[styles.locationOptionText, isSelected && styles.locationOptionTextSelected]}>
                  {opt}
                </Text>
                {isSelected && <Ionicons name="checkmark-circle" size={20} color={colors.textPrimary} style={{ marginLeft: 'auto' }} />}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </PostFlowPickerModal>
    );
  };

  return (
    <View style={styles.stageContainer}>
      {/* Fixed Header */}
      <View style={[styles.fixedHeader, { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 20) }]}>
        <TouchableOpacity
          style={styles.headerBackBtn}
          onPress={() => {
            triggerHaptic();
            onBack();
          }}
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Specifications</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.stageScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* DYNAMIC REACTIVE SPECIFICATION FIELDS */}
          {activeFields.map((field) => {
            const val = attributes[field.key] || '';
            const suggestions = getFieldSuggestions(field.key);
            const label = getDynamicFieldLabel(field);
            const placeholder = getDynamicFieldPlaceholder(field);

            if (suggestions.length > 0) {
              return (
                <View key={field.key} style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>
                    {label} {field.required && <Text style={{ color: '#EF4444' }}>*</Text>}
                  </Text>
                  <TouchableOpacity
                    style={styles.specPickerBox}
                    onPress={() => {
                      triggerHaptic();
                      setOptionBrowserSearch('');
                      setActiveOptionBrowser({
                        fieldKey: field.key,
                        fieldLabel: label,
                        options: suggestions,
                      });
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.specPickerValue,
                        !val && styles.specPickerPlaceholder,
                      ]}
                      numberOfLines={1}
                    >
                      {val || placeholder}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              );
            }

            return (
              <View key={field.key} style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  {label} {field.required && <Text style={{ color: '#EF4444' }}>*</Text>}
                </Text>
                <TextInput
                  style={styles.textInput}
                  placeholder={placeholder}
                  placeholderTextColor="#94A3B8"
                  value={val}
                  onChangeText={(text) => {
                    setAttributes((prev) => ({ ...prev, [field.key]: text }));
                  }}
                />
              </View>
            );
          })}

          {/* CONDITION DROPDOWN SELECTOR */}
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>
              Condition <Text style={{ color: '#EF4444' }}>*</Text>
            </Text>
            <TouchableOpacity
              style={styles.pickerSelectorBox}
              onPress={() => {
                triggerHaptic();
                setShowConditionPicker(true);
              }}
              activeOpacity={0.8}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.pickerValueCategory, !condition && { color: '#94A3B8', fontWeight: '500' }]}>
                  {CONDITION_OPTIONS.find((c) => c.key === condition)?.label || 'None (Select Condition)'}
                </Text>
                <Text style={styles.pickerValueSubcategory}>
                  {CONDITION_OPTIONS.find((c) => c.key === condition)?.sub || 'Select item condition or leave as none'}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          {/* DESCRIPTION */}
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Description (Optional)</Text>
            <TextInput
              style={[styles.textInput, styles.textAreaInput]}
              placeholder="Details, warranty, included accessories, reasons for selling..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={description}
              onChangeText={setDescription}
            />
          </View>

          {/* PRICE (TZS) & NEGOTIATION */}
          <View style={styles.priceCard}>
            <Text style={styles.inputLabel}>
              Price (TZS) <Text style={{ color: '#EF4444' }}>*</Text>
            </Text>
            <View style={styles.priceInputRow}>
              <TextInput
                style={styles.priceTextInput}
                placeholder="e.g. 1,500,000"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                value={priceTzs}
                onChangeText={(val) => {
                  const clean = val.replace(/\D/g, '');
                  setPriceTzs(clean ? parseInt(clean, 10).toLocaleString() : '');
                }}
              />
              <Text style={styles.priceCurrencySuffix}>TZS</Text>
            </View>

            {/* Negotiation Preference */}
            <View style={styles.negotiationRow}>
              <Text style={styles.negotiationPrompt}>Are you open to negotiation?</Text>
              <View style={styles.negotiationToggleGroup}>
                <TouchableOpacity
                  style={[styles.negotiationOption, isNegotiable && styles.negotiationOptionActive]}
                  onPress={() => {
                    triggerHaptic();
                    setIsNegotiable(true);
                  }}
                >
                  <Text style={[styles.negotiationOptionText, isNegotiable && styles.negotiationOptionTextActive]}>
                    Negotiable
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.negotiationOption, !isNegotiable && styles.negotiationOptionActive]}
                  onPress={() => {
                    triggerHaptic();
                    setIsNegotiable(false);
                  }}
                >
                  <Text style={[styles.negotiationOptionText, !isNegotiable && styles.negotiationOptionTextActive]}>
                    Fixed Price
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* EDIT MODE ONLY: AVAILABILITY STATUS TOGGLE */}
          {editMode && (
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.negotiationPrompt}>Listing Availability</Text>
              <View style={styles.negotiationToggleGroup}>
                <TouchableOpacity
                  style={[
                    styles.negotiationOption,
                    listingStatus === 'active' && styles.negotiationOptionActive,
                  ]}
                  onPress={() => {
                    triggerHaptic();
                    setListingStatus('active');
                  }}
                >
                  <Text
                    style={[
                      styles.negotiationOptionText,
                      listingStatus === 'active' && styles.negotiationOptionTextActive,
                    ]}
                  >
                    Available
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.negotiationOption,
                    listingStatus === 'sold' && { backgroundColor: '#DC2626', borderColor: '#DC2626' },
                  ]}
                  onPress={() => {
                    triggerHaptic();
                    setListingStatus('sold');
                  }}
                >
                  <Text
                    style={[
                      styles.negotiationOptionText,
                      listingStatus === 'sold' && styles.negotiationOptionTextActive,
                    ]}
                  >
                    Mark as Sold
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* PUBLISH / SAVE + DELETE ACTIONS */}
          {editMode && onDeleteListing ? (
            <View style={styles.editActionsRow}>
              <TouchableOpacity
                style={[styles.editSaveBtn, isSubmitting && { opacity: 0.6 }]}
                onPress={handlePublishListing}
                disabled={isSubmitting}
                activeOpacity={0.88}
              >
                {isSubmitting ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <ActivityIndicator color={colors.primaryText} style={{ marginRight: 8 }} />
                    <Text style={styles.editSaveBtnText}>
                      {uploadProgressText || 'Saving...'}
                    </Text>
                  </View>
                ) : (
                  <>
                    <Ionicons
                      name="checkmark"
                      size={17}
                      color={colors.primaryText}
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.editSaveBtnText}>Save</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.editDeleteBtn, isSubmitting && { opacity: 0.5 }]}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setShowDeleteConfirm(true);
                }}
                disabled={isSubmitting}
                activeOpacity={0.82}
              >
                <Ionicons
                  name="trash-outline"
                  size={17}
                  color={colors.danger}
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.editDeleteBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.publishBtn, isSubmitting && { opacity: 0.6 }]}
              onPress={handlePublishListing}
              disabled={isSubmitting}
              activeOpacity={0.88}
            >
              {isSubmitting ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primaryText} style={{ marginRight: 10 }} />
                  <Text style={styles.publishBtnText}>
                    {uploadProgressText || (editMode ? 'Saving...' : 'Publishing...')}
                  </Text>
                </View>
              ) : (
                <Text style={styles.publishBtnText}>{editMode ? 'Save Changes' : 'Publish'}</Text>
              )}
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* MODAL: DYNAMIC SELECT FIELD PICKER */}
      {renderDynamicSelectModal()}

      {/* MODAL: CONDITION PICKER */}
      {renderConditionPickerModal()}

      {/* MODAL: OPTION BROWSER SHEET */}
      {renderOptionBrowserModal()}

      {/* EDIT MODE ONLY: DELETE CONFIRMATION */}
      {editMode && onDeleteListing && (
        <CenteredConfirmDialog
          visible={showDeleteConfirm}
          title="Delete this listing?"
          message={`"${title || 'This listing'}" will be permanently removed from your profile and feed.`}
          confirmText="Delete"
          cancelText="Cancel"
          isDestructive={true}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={() => {
            setShowDeleteConfirm(false);
            onDeleteListing();
          }}
        />
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  stageContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  fixedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.bg,
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  stageScrollContent: {
    padding: 20,
    paddingBottom: 60,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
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
  textAreaInput: {
    minHeight: 90,
    textAlignVertical: 'top',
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
  specPickerBox: {
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  specPickerValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
    marginRight: 8,
  },
  specPickerPlaceholder: {
    color: colors.textMuted,
    fontWeight: '500',
  },
  priceCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 20,
  },
  priceInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    height: 52,
    marginBottom: 14,
  },
  priceTextInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  priceCurrencySuffix: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textSecondary,
    marginLeft: 8,
  },
  negotiationRow: {
    marginTop: 6,
  },
  negotiationPrompt: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  negotiationToggleGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  negotiationOption: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  negotiationOptionActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  negotiationOptionText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  negotiationOptionTextActive: {
    color: colors.primaryText,
  },
  publishBtn: {
    backgroundColor: colors.primaryBg,
    borderRadius: 18,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  publishBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primaryText,
  },
  editActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    marginBottom: 20,
  },
  editSaveBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editSaveBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primaryText,
  },
  editDeleteBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.cardBg,
    borderWidth: 1.5,
    borderColor: colors.dangerBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editDeleteBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.danger,
  },
  sheetModalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    justifyContent: 'flex-end',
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
    maxHeight: Math.round(SCREEN_HEIGHT * 0.72),
    marginTop: 50,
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
  conditionModalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardBg,
    marginBottom: 8,
  },
  conditionModalRowSelected: {
    borderColor: colors.outlineStroke,
    backgroundColor: colors.surfaceElevated,
  },
  conditionModalTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  conditionModalTitleSelected: {
    color: colors.textPrimary,
  },
  conditionModalSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  customOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
    marginBottom: 8,
  },
  customOptionText: {
    fontSize: 13,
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
  locationOptionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationOptionTextSelected: {
    color: colors.textPrimary,
  },
});
