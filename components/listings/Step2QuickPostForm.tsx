import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../lib/core/supabase';
import { ThemeColors, useTheme } from '../../lib/core/themeContext';
import {
  sanitizeListingText,
  sanitizeListingTitle,
} from '../../lib/core/textNormalize';
import {
  ANDROID_BATTERY_OPTIONS,
  APPLE_BATTERY_HEALTH_OPTIONS,
  CANONICAL_CATEGORIES,
  DEFAULT_DYNAMIC_FIELDS,
  DynamicFieldDef,
  MainCategoryItem,
  POPULAR_LOCATIONS,
  RAM_OPTIONS,
  REAL_COLORS,
  SCREEN_SIZE_OPTIONS,
  STORAGE_OPTIONS,
  SUBCATEGORY_FIELDS_MAP,
  SubcategoryItem,
} from '../../lib/commerce/taxonomy';
import {
  CategorySuggestion,
  findCategoryByIds,
  loadLastUsedCategory,
  saveLastUsedCategory,
  searchSubcategories,
  suggestCategoriesFromTitle,
} from '../../lib/commerce/categorySuggest';
import {
  getMultiGenreSuggestedTracks,
  MusicTrack,
} from '../../lib/media/musicService';
import { uploadListingPhoto } from '../../lib/media/sellerStorage';
import { inferVideoMimeType, uploadMediaToR2 } from '../../lib/media/r2UploadService';
import {
  compressVideoForUpload,
  generateVideoThumbnail,
} from '../../lib/media/videoCompression';
import { enqueueUploadJob } from '../../lib/media/uploadQueue';
import { clampMediaRatio, setCachedMediaRatio } from '../../lib/media/mediaRatioCache';
import { notifyFollowersNewPost } from '../../lib/notifications/pushService';
import { MusicPickerModal } from '../feed/MusicPickerModal';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { PostFlowPickerModal } from './PostFlowPickerModal';
import { VideoCoverPickerModal } from './VideoCoverPickerModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface SupabaseLocationItem {
  id: string;
  name: string;
  ward?: string | null;
  district?: string | null;
  region?: string | null;
  is_popular_hub?: boolean | null;
}

const CONDITION_PILLS: Array<{ key: string; label: string }> = [
  { key: 'brand_new', label: 'Brand New' },
  { key: 'used_like_new', label: 'Like New' },
  { key: 'used_good', label: 'Good' },
  { key: 'refurbished', label: 'Refurbished' },
];

const QUICK_CATEGORY_SUBCATEGORY_IDS: string[] = [
  'mobile_phones',
  'mens_clothing',
  'womens_clothing',
  'mens_shoes',
  'laptops',
  'phone_accessories',
  'cars',
  'sofas_living_room',
  'apartments_for_rent',
  'skincare',
];

interface Step2QuickPostFormProps {
  selectedPhotos: string[];
  selectedVideoUri?: string | null;
  videoCoverUri?: string | null;
  onChangeVideoCoverUri?: (uri: string | null) => void;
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
  seller: any;
  onBack: () => void;
  onCancel?: () => void;
  onPostCreated: (newListing: any) => void;
  onClose: () => void;
  editMode?: boolean;
  initialListing?: any;
  onSaveEdit?: (payload: any) => Promise<boolean> | void;
  onDeleteListing?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const Step2QuickPostForm: React.FC<Step2QuickPostFormProps> = ({
  selectedPhotos,
  selectedVideoUri = null,
  videoCoverUri = null,
  onChangeVideoCoverUri,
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
  seller,
  onBack,
  onCancel: _onCancel,
  onPostCreated,
  onClose,
  editMode = false,
  initialListing = null,
  onSaveEdit,
  onDeleteListing,
  onDirtyChange,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const priceInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const reopenSpecsRef = useRef(false);

  const activeVideoSourceUri =
    selectedVideoUri ||
    (editMode && initialListing?.media_type === 'video'
      ? initialListing?.video_url || null
      : null);
  const isVideoPost = Boolean(activeVideoSourceUri);

  const [localVideoCoverUri, setLocalVideoCoverUri] = useState<string | null>(
    () =>
      videoCoverUri ||
      initialListing?.thumbnail_url ||
      (isVideoPost ? selectedPhotos[0] || null : null)
  );
  const [showCoverPicker, setShowCoverPicker] = useState(false);

  useEffect(() => {
    if (videoCoverUri) {
      setLocalVideoCoverUri(videoCoverUri);
    }
  }, [videoCoverUri]);

  useEffect(() => {
    if (!isVideoPost || !activeVideoSourceUri) return;
    if (localVideoCoverUri) return;
    let cancelled = false;
    (async () => {
      try {
        const autoThumb = await generateVideoThumbnail(activeVideoSourceUri);
        if (!cancelled && autoThumb) {
          setLocalVideoCoverUri(autoThumb);
          onChangeVideoCoverUri?.(autoThumb);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [isVideoPost, activeVideoSourceUri, localVideoCoverUri, onChangeVideoCoverUri]);

  const [priceTzs, setPriceTzs] = useState<string>(() => {
    if (!initialListing) return '';
    const digits = String(
      initialListing.price_tzs ?? initialListing.price ?? ''
    ).replace(/[^0-9]/g, '');
    return digits ? parseInt(digits, 10).toLocaleString() : '';
  });
  const [isNegotiable, setIsNegotiable] = useState<boolean>(() => {
    if (initialListing?.is_negotiable !== undefined) {
      return Boolean(initialListing.is_negotiable);
    }
    if (initialListing?.attributes?.is_negotiable !== undefined) {
      return Boolean(initialListing.attributes.is_negotiable);
    }
    return true;
  });
  const [condition, setCondition] = useState<string>(
    editMode ? initialListing?.condition ?? '' : ''
  );
  const [description, setDescription] = useState<string>(
    initialListing?.description || ''
  );
  const [listingStatus, setListingStatus] = useState<'active' | 'sold'>(
    initialListing?.status === 'sold' ? 'sold' : 'active'
  );
  const [attributes, setAttributes] = useState<Record<string, any>>(() => {
    if (
      initialListing?.attributes &&
      typeof initialListing.attributes === 'object'
    ) {
      const copy = { ...initialListing.attributes };
      delete copy.music_track;
      return copy;
    }
    return {};
  });

  const [showSpecsSheet, setShowSpecsSheet] = useState(false);
  const [lastUsedCategory, setLastUsedCategory] =
    useState<CategorySuggestion | null>(null);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [expandedMainCatId, setExpandedMainCatId] = useState<string | null>(
    selectedCategory?.id || null
  );

  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [locationSearch, setLocationSearch] = useState('');
  const [dbLocations, setDbLocations] = useState<SupabaseLocationItem[]>([]);
  const [isLoadingLocations, setIsLoadingLocations] = useState(false);
  const locationSearchTimeoutRef = useRef<any>(null);

  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [dbFields, setDbFields] = useState<any[]>([]);
  const [dbOptions, setDbOptions] = useState<Record<string, string[]>>({});
  const [isLoadingTaxonomy, setIsLoadingTaxonomy] = useState(false);
  const [activeSelectField, setActiveSelectField] =
    useState<DynamicFieldDef | null>(null);
  const [activeOptionBrowser, setActiveOptionBrowser] = useState<{
    fieldKey: string;
    fieldLabel: string;
    options: string[];
  } | null>(null);
  const [optionBrowserSearch, setOptionBrowserSearch] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');

  const [musicSessionSeed] = useState<string>(
    () => `${Date.now()}_${Math.random().toString(36).slice(2)}`
  );
  const quickAudioTracks = useMemo(
    () => getMultiGenreSuggestedTracks(2, musicSessionSeed),
    [musicSessionSeed]
  );
  const quickLocations = useMemo(() => POPULAR_LOCATIONS.slice(0, 7), []);

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (editMode) return;
    let active = true;
    void loadLastUsedCategory().then((res) => {
      if (active) setLastUsedCategory(res);
    });
    return () => {
      active = false;
    };
  }, [editMode]);

  useEffect(() => {
    if (!editMode || !onDirtyChange || !initialListing) return;
    const origTitle = (initialListing.title || '').trim();
    const origPrice = String(
      initialListing.price_tzs ?? initialListing.price ?? ''
    ).replace(/[^0-9]/g, '');
    const curPrice = priceTzs.replace(/[^0-9]/g, '');
    const origDesc = (initialListing.description || '').trim();
    const origLoc = (
      initialListing.location ||
      initialListing.sellers?.location ||
      ''
    ).trim();
    const origStatus = initialListing.status === 'sold' ? 'sold' : 'active';
    const origMusicId =
      (initialListing.music_track || initialListing.attributes?.music_track)
        ?.id || null;
    const origCondition = initialListing.condition ?? '';
    const dirty =
      title.trim() !== origTitle ||
      curPrice !== origPrice ||
      description.trim() !== origDesc ||
      location.trim() !== origLoc ||
      listingStatus !== origStatus ||
      condition !== origCondition ||
      (selectedMusicTrack?.id || null) !== origMusicId ||
      (isVideoPost &&
        (localVideoCoverUri || null) !==
          (initialListing.thumbnail_url || selectedPhotos[0] || null));
    onDirtyChange(dirty);
  }, [
    editMode,
    initialListing,
    title,
    priceTzs,
    description,
    location,
    listingStatus,
    condition,
    selectedMusicTrack?.id,
    isVideoPost,
    localVideoCoverUri,
    selectedPhotos,
    onDirtyChange,
  ]);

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
        setDbFields(
          configsRes.data && configsRes.data.length > 0 ? configsRes.data : []
        );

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
    if (!selectedSubcategory) return [];
    if (dbFields.length > 0) {
      return dbFields.map((f) => ({
        key: f.attribute_key,
        label: f.label || f.attribute_key,
        placeholder: f.placeholder || `Enter ${f.label || f.attribute_key}`,
        type: 'text' as const,
      }));
    }
    return SUBCATEGORY_FIELDS_MAP[selectedSubcategory.id] || DEFAULT_DYNAMIC_FIELDS;
  }, [selectedSubcategory, dbFields]);

  const filledSpecCount = useMemo(() => {
    return activeFields.filter(
      (f) => String(attributes[f.key] ?? '').trim().length > 0
    ).length;
  }, [activeFields, attributes]);

  const titleSuggestions = useMemo(
    () => suggestCategoriesFromTitle(title, 3),
    [title]
  );

  const quickCategoryChips = useMemo(() => {
    const items: Array<{
      category: MainCategoryItem;
      subcategory: SubcategoryItem;
      isRecent?: boolean;
    }> = [];
    const seenSubIds = new Set<string>();

    const pushUnique = (
      category: MainCategoryItem,
      subcategory: SubcategoryItem,
      isRecent?: boolean
    ) => {
      if (seenSubIds.has(subcategory.id)) return;
      seenSubIds.add(subcategory.id);
      items.push({ category, subcategory, isRecent });
    };

    if (lastUsedCategory) {
      pushUnique(lastUsedCategory.category, lastUsedCategory.subcategory, true);
    }
    for (const s of titleSuggestions) {
      pushUnique(s.category, s.subcategory);
    }
    for (const subId of QUICK_CATEGORY_SUBCATEGORY_IDS) {
      const found = findCategoryByIds(null, subId);
      if (found) {
        pushUnique(found.category, found.subcategory);
      }
    }

    return items;
  }, [lastUsedCategory, titleSuggestions]);

  const brandLower = String(attributes.brand || attributes.make || '').toLowerCase();
  const modelLower = String(attributes.model || '').toLowerCase();
  const isApple =
    brandLower.includes('apple') ||
    modelLower.includes('iphone') ||
    modelLower.includes('ipad');

  const getFieldSuggestions = (fieldKey: string): string[] => {
    const currentBrand = String(attributes.brand || attributes.make || '')
      .toLowerCase()
      .trim();

    if (currentBrand) {
      const parentKey = `${fieldKey}::${currentBrand}`;
      if (dbOptions[parentKey] && dbOptions[parentKey].length > 0) {
        return dbOptions[parentKey];
      }
      const matchingKey = Object.keys(dbOptions).find(
        (k) =>
          k.startsWith(`${fieldKey}::`) &&
          (currentBrand.includes(k.split('::')[1]) ||
            k.split('::')[1].includes(currentBrand))
      );
      if (matchingKey && dbOptions[matchingKey]) {
        return dbOptions[matchingKey];
      }
    }

    if (dbOptions[fieldKey] && dbOptions[fieldKey].length > 0) {
      return dbOptions[fieldKey];
    }

    if (fieldKey === 'color') return REAL_COLORS;
    if (fieldKey === 'storage_gb') return STORAGE_OPTIONS;
    if (fieldKey === 'ram_gb') return RAM_OPTIONS;
    if (fieldKey === 'battery_mah' || fieldKey === 'battery_health') {
      return isApple ? APPLE_BATTERY_HEALTH_OPTIONS : ANDROID_BATTERY_OPTIONS;
    }
    if (fieldKey === 'screen_size_in') return SCREEN_SIZE_OPTIONS;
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
      return isApple
        ? 'Select battery health e.g. 85%'
        : 'Select capacity e.g. 5000 mAh';
    }
    return field.placeholder;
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
      void fetchDefaultLocations();
    }
  }, [showLocationPicker]);

  const handleLocationSearchChange = (text: string) => {
    setLocationSearch(text);
    if (locationSearchTimeoutRef.current) {
      clearTimeout(locationSearchTimeoutRef.current);
    }
    const trimmed = text.trim();
    if (!trimmed) {
      void fetchDefaultLocations();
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
          .or(
            `name.ilike.%${queryClean}%,ward.ilike.%${queryClean}%,district.ilike.%${queryClean}%,region.ilike.%${queryClean}%`
          )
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

  const categorySearchResults = useMemo(() => {
    if (!categorySearch.trim()) return [];
    return searchSubcategories(categorySearch);
  }, [categorySearch]);

  const handlePickCategoryPair = (
    cat: MainCategoryItem,
    sub: SubcategoryItem
  ) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedCategory(cat);
    setSelectedSubcategory(sub);
    setShowCategoryPicker(false);
    setCategorySearch('');
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      Alert.alert('Title Required', 'Please add a title for your post.');
      return;
    }
    const cleanPrice = parseFloat(priceTzs.replace(/[^0-9.]/g, ''));
    if (!cleanPrice || isNaN(cleanPrice)) {
      Alert.alert('Price Required', 'Please enter a valid price in TZS.');
      priceInputRef.current?.focus();
      return;
    }
    if (!editMode && (!selectedCategory || !selectedSubcategory)) {
      Alert.alert('Category Required', 'Please choose a category.');
      return;
    }
    if (!location.trim()) {
      Alert.alert('Location Required', 'Please add a location.');
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

    if (editMode && onSaveEdit) {
      setIsSubmitting(true);
      setUploadProgressText('Saving...');
      try {
        const uploadedImageUrls: string[] = [];
        let primaryMediaDims: { width: number; height: number } | null = null;
        let updatedThumbnailUrl: string | undefined;

        if (isVideoPost && localVideoCoverUri) {
          if (/^https?:\/\//i.test(localVideoCoverUri)) {
            updatedThumbnailUrl = localVideoCoverUri;
            uploadedImageUrls.push(localVideoCoverUri);
          } else {
            setUploadProgressText('Uploading video cover...');
            const coverUpload = await uploadListingPhoto(
              localVideoCoverUri,
              seller?.id
            );
            if (coverUpload?.url) {
              updatedThumbnailUrl = coverUpload.url;
              uploadedImageUrls.push(coverUpload.url);
              if (coverUpload.width && coverUpload.height) {
                primaryMediaDims = {
                  width: coverUpload.width,
                  height: coverUpload.height,
                };
              }
            }
          }
        } else {
          for (let i = 0; i < selectedPhotos.length; i++) {
            const uri = selectedPhotos[i];
            if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
              uploadedImageUrls.push(uri);
            } else {
              setUploadProgressText(
                `Uploading photo ${i + 1} of ${selectedPhotos.length}...`
              );
              const uploadRes = await uploadListingPhoto(uri, seller?.id);
              if (uploadRes?.url) {
                uploadedImageUrls.push(uploadRes.url);
                if (i === 0 && uploadRes.width && uploadRes.height) {
                  primaryMediaDims = {
                    width: uploadRes.width,
                    height: uploadRes.height,
                  };
                }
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
          const isVideoEdit = Boolean(
            initialListing?.media_type === 'video' && initialListing?.video_url
          );
          const clampedRatio = clampMediaRatio(
            primaryMediaDims.width,
            primaryMediaDims.height,
            isVideoEdit
          );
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

        const ok = await onSaveEdit({
          title: sanitizeListingTitle(title, ''),
          price_tzs: cleanPrice,
          description: sanitizeListingText(description),
          location: location.trim() || 'Dar es Salaam, Tanzania',
          status: listingStatus,
          images: uploadedImageUrls,
          thumbnail_url: updatedThumbnailUrl,
          category: selectedCategory?.id || initialListing?.category || 'other',
          subcategory:
            selectedSubcategory?.id || initialListing?.subcategory || null,
          condition: condition || 'used_good',
          is_negotiable: isNegotiable,
          attributes: mergedAttributes,
          music_track: selectedMusicTrack || null,
        });
        if (ok !== false) {
          onClose();
        }
      } catch (err: any) {
        Alert.alert(
          'Save Failed',
          err?.message || 'Could not save listing changes.'
        );
      } finally {
        setIsSubmitting(false);
        setUploadProgressText('');
      }
      return;
    }

    if (selectedCategory && selectedSubcategory) {
      void saveLastUsedCategory(selectedCategory.id, selectedSubcategory.id);
    }

    const snapVideoUri = selectedVideoUri;
    const snapVideoCoverUri = localVideoCoverUri || videoCoverUri;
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
      initialStage: snapVideoUri
        ? 'Preparing product video...'
        : 'Uploading listing photos...',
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
                primaryMediaDims = {
                  width: uploadRes.width,
                  height: uploadRes.height,
                };
              }
            }
          }
          const base = snapVideoUri ? 78 : 15;
          const span = snapVideoUri ? 12 : 70;
          setProgress(
            base +
              Math.round(((i + 1) / Math.max(1, snapPhotos.length)) * span)
          );
        }

        if (uploadedVideoUrl && uploadedImageUrls.length === 0) {
          setStage('Preparing video cover...');
          setProgress(86);
          const localThumbUri =
            snapVideoCoverUri || (await generateVideoThumbnail(snapVideoUri!));
          if (localThumbUri) {
            if (/^https?:\/\//i.test(localThumbUri)) {
              uploadedThumbnailUrl = localThumbUri;
              uploadedImageUrls.push(uploadedThumbnailUrl);
            } else {
              const thumbRes = await uploadListingPhoto(
                localThumbUri,
                snapSeller?.id
              );
              if (thumbRes?.url && /^https?:\/\//i.test(thumbRes.url)) {
                uploadedThumbnailUrl = thumbRes.url;
                uploadedImageUrls.push(uploadedThumbnailUrl);
                if (!primaryMediaDims && thumbRes.width && thumbRes.height) {
                  primaryMediaDims = {
                    width: thumbRes.width,
                    height: thumbRes.height,
                  };
                }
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
          ? clampMediaRatio(
              primaryMediaDims.width,
              primaryMediaDims.height,
              Boolean(uploadedVideoUrl)
            )
          : null;
        if (computedRatio != null) {
          mergedAttributes.media_aspect_ratio = Number(computedRatio.toFixed(3));
          setCachedMediaRatio(
            uploadedThumbnailUrl || uploadedImageUrls[0],
            computedRatio
          );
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
          .select(
            '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
          )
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
            listingTitle: String(
              newListing.title || snapTitle.trim() || 'New listing'
            ),
            listingImage:
              newListing.thumbnail_url || uploadedImageUrls[0] || null,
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

  const renderCategoryPickerModal = () => (
    <PostFlowPickerModal
      visible={showCategoryPicker}
      onClose={() => {
        setShowCategoryPicker(false);
        setCategorySearch('');
      }}
      title="Category"
      searchable
      searchValue={categorySearch}
      onSearchChange={setCategorySearch}
      searchPlaceholder="Search categories (e.g. Phones, Cars, Sofa)..."
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 30 }}
      >
        {categorySearch.trim().length > 0 ? (
          categorySearchResults.length > 0 ? (
            categorySearchResults.map(({ category, subcategory }) => {
              const isSelected = selectedSubcategory?.id === subcategory.id;
              return (
                <TouchableOpacity
                  key={`${category.id}:${subcategory.id}`}
                  style={[
                    styles.searchCatRow,
                    isSelected && styles.searchCatRowSelected,
                  ]}
                  onPress={() => handlePickCategoryPair(category, subcategory)}
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.subCatIconWrap,
                      isSelected && styles.subCatIconWrapSelected,
                    ]}
                  >
                    <Ionicons
                      name={(subcategory.icon as any) || 'pricetag-outline'}
                      size={16}
                      color={isSelected ? colors.primaryText : colors.textSecondary}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text
                      style={[
                        styles.searchCatTitle,
                        isSelected && styles.searchCatTitleSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {subcategory.label}
                    </Text>
                    <Text style={styles.searchCatParent} numberOfLines={1}>
                      {category.label}
                    </Text>
                  </View>
                  <Ionicons
                    name={isSelected ? 'checkmark-circle' : 'chevron-forward'}
                    size={18}
                    color={isSelected ? colors.textPrimary : colors.textMuted}
                  />
                </TouchableOpacity>
              );
            })
          ) : (
            <View style={styles.emptySearchWrap}>
              <Ionicons
                name="search-outline"
                size={28}
                color={colors.textMuted}
                style={{ marginBottom: 6 }}
              />
              <Text style={styles.emptySearchText}>
                No categories matching "{categorySearch.trim()}"
              </Text>
            </View>
          )
        ) : (
          <>
            {lastUsedCategory && (
              <TouchableOpacity
                style={[
                  styles.searchCatRow,
                  selectedSubcategory?.id === lastUsedCategory.subcategory.id &&
                    styles.searchCatRowSelected,
                  { marginBottom: 8 },
                ]}
                onPress={() =>
                  handlePickCategoryPair(
                    lastUsedCategory.category,
                    lastUsedCategory.subcategory
                  )
                }
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.subCatIconWrap,
                    selectedSubcategory?.id ===
                      lastUsedCategory.subcategory.id &&
                      styles.subCatIconWrapSelected,
                  ]}
                >
                  <Ionicons
                    name="time-outline"
                    size={16}
                    color={
                      selectedSubcategory?.id ===
                      lastUsedCategory.subcategory.id
                        ? colors.primaryText
                        : colors.textSecondary
                    }
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text
                    style={[
                      styles.searchCatTitle,
                      selectedSubcategory?.id ===
                        lastUsedCategory.subcategory.id &&
                        styles.searchCatTitleSelected,
                    ]}
                    numberOfLines={1}
                  >
                    Recent · {lastUsedCategory.subcategory.label}
                  </Text>
                  <Text style={styles.searchCatParent} numberOfLines={1}>
                    {lastUsedCategory.category.label}
                  </Text>
                </View>
                <Ionicons
                  name={
                    selectedSubcategory?.id === lastUsedCategory.subcategory.id
                      ? 'checkmark-circle'
                      : 'chevron-forward'
                  }
                  size={18}
                  color={
                    selectedSubcategory?.id === lastUsedCategory.subcategory.id
                      ? colors.textPrimary
                      : colors.textMuted
                  }
                />
              </TouchableOpacity>
            )}
            {CANONICAL_CATEGORIES.map((mainCat) => {
            const isExpanded = expandedMainCatId === mainCat.id;
            return (
              <View key={mainCat.id} style={styles.catGroupWrap}>
                <TouchableOpacity
                  style={[
                    styles.catMainRow,
                    isExpanded && styles.catMainRowSelected,
                  ]}
                  onPress={() => {
                    triggerHaptic();
                    setExpandedMainCatId(isExpanded ? null : mainCat.id);
                  }}
                  activeOpacity={0.78}
                >
                  <Ionicons
                    name={mainCat.icon as any}
                    size={19}
                    color={colors.textPrimary}
                    style={{ marginRight: 10 }}
                  />
                  <Text style={[styles.catMainLabel, { flex: 1 }]} numberOfLines={1}>
                    {mainCat.label}
                  </Text>
                  <Ionicons
                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>

                {isExpanded && (
                  <View style={styles.subCatCascadeBox}>
                    {mainCat.subcategories.map((sub) => {
                      const isSubSelected = selectedSubcategory?.id === sub.id;
                      return (
                        <TouchableOpacity
                          key={sub.id}
                          style={[
                            styles.subCatCard,
                            isSubSelected && styles.subCatCardSelected,
                          ]}
                          onPress={() => handlePickCategoryPair(mainCat, sub)}
                          activeOpacity={0.75}
                        >
                          <View
                            style={[
                              styles.subCatIconWrap,
                              isSubSelected && styles.subCatIconWrapSelected,
                            ]}
                          >
                            <Ionicons
                              name={(sub.icon as any) || 'pricetag-outline'}
                              size={15}
                              color={
                                isSubSelected
                                  ? colors.primaryText
                                  : colors.textSecondary
                              }
                            />
                          </View>
                          <Text
                            style={[
                              styles.subCatLabel,
                              isSubSelected && styles.subCatLabelSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {sub.label}
                          </Text>
                          <Ionicons
                            name={
                              isSubSelected
                                ? 'checkmark-circle'
                                : 'chevron-forward'
                            }
                            size={18}
                            color={
                              isSubSelected
                                ? colors.textPrimary
                                : colors.textMuted
                            }
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            );
            })}
          </>
        )}
      </ScrollView>
    </PostFlowPickerModal>
  );

  const renderLocationPickerModal = () => (
    <PostFlowPickerModal
      visible={showLocationPicker}
      onClose={() => setShowLocationPicker(false)}
      title="Location"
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
              <Ionicons
                name="location-outline"
                size={32}
                color="#94A3B8"
                style={{ marginBottom: 8 }}
              />
              <Text style={styles.locationEmptyText}>
                {locationSearch.trim()
                  ? `No locations found matching "${locationSearch}"`
                  : 'No locations available'}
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
                  <Ionicons
                    name="add-circle-outline"
                    size={18}
                    color={colors.textPrimary}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.customLocationBtnText}>
                    Use "{locationSearch.trim()}"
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
          const subDetail = [item.ward, item.district, item.region]
            .filter(Boolean)
            .join(' • ');

          return (
            <TouchableOpacity
              style={[
                styles.locationOptionRow,
                isSelected && styles.locationOptionRowSelected,
              ]}
              onPress={() => {
                triggerHaptic();
                setLocation(formatted);
                setShowLocationPicker(false);
              }}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.locationOptionIconWrap,
                  isSelected && styles.locationOptionIconWrapSelected,
                ]}
              >
                <Ionicons
                  name="location-sharp"
                  size={15}
                  color={isSelected ? colors.primaryText : colors.textPrimary}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text
                    style={[
                      styles.locationOptionText,
                      isSelected && styles.locationOptionTextSelected,
                    ]}
                  >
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
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color={colors.textPrimary}
                  style={{ marginLeft: 8 }}
                />
              )}
            </TouchableOpacity>
          );
        }}
      />
    </PostFlowPickerModal>
  );

  const renderSpecsSheetModal = () => (
    <PostFlowPickerModal
      visible={showSpecsSheet}
      onClose={() => setShowSpecsSheet(false)}
      title="Specifications"
      sheetHeightRatio={0.78}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {isLoadingTaxonomy && activeFields.length === 0 ? (
          <ActivityIndicator
            size="small"
            color={colors.textPrimary}
            style={{ paddingVertical: 20 }}
          />
        ) : (
          activeFields.map((field) => {
            const val = attributes[field.key] || '';
            const suggestions = getFieldSuggestions(field.key);
            const label = getDynamicFieldLabel(field);
            const placeholder = getDynamicFieldPlaceholder(field);

            if (field.type === 'select' && field.options?.length) {
              return (
                <View key={field.key} style={styles.specFieldWrap}>
                  <Text style={styles.specFieldLabel}>{label}</Text>
                  <TouchableOpacity
                    style={styles.specPickerBox}
                    onPress={() => {
                      triggerHaptic();
                      reopenSpecsRef.current = true;
                      setShowSpecsSheet(false);
                      setActiveSelectField(field);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.specPickerValue,
                        !val && styles.specPickerPlaceholder,
                      ]}
                      numberOfLines={1}
                    >
                      {val || placeholder || `Select ${label}`}
                    </Text>
                    <Ionicons name="chevron-down" size={17} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              );
            }

            if (suggestions.length > 0) {
              return (
                <View key={field.key} style={styles.specFieldWrap}>
                  <Text style={styles.specFieldLabel}>{label}</Text>
                  <TouchableOpacity
                    style={styles.specPickerBox}
                    onPress={() => {
                      triggerHaptic();
                      reopenSpecsRef.current = true;
                      setShowSpecsSheet(false);
                      setOptionBrowserSearch('');
                      setActiveOptionBrowser({
                        fieldKey: field.key,
                        fieldLabel: label,
                        options: suggestions,
                      });
                    }}
                    activeOpacity={0.75}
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
                    <Ionicons name="chevron-down" size={17} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              );
            }

            return (
              <View key={field.key} style={styles.specFieldWrap}>
                <Text style={styles.specFieldLabel}>{label}</Text>
                <TextInput
                  style={styles.specTextInput}
                  placeholder={placeholder}
                  placeholderTextColor="#94A3B8"
                  value={val}
                  onChangeText={(text) =>
                    setAttributes((prev) => ({
                      ...prev,
                      [field.key]: text,
                    }))
                  }
                />
              </View>
            );
          })
        )}

        <TouchableOpacity
          style={styles.specsDoneBtn}
          onPress={() => {
            triggerHaptic();
            setShowSpecsSheet(false);
          }}
          activeOpacity={0.88}
        >
          <Text style={styles.specsDoneBtnText}>Done</Text>
        </TouchableOpacity>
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

    const closeBrowser = () => {
      setActiveOptionBrowser(null);
      if (reopenSpecsRef.current) {
        reopenSpecsRef.current = false;
        setShowSpecsSheet(true);
      }
    };

    const handleSelectOption = (fieldKey: string, value: string) => {
      triggerHaptic();
      setAttributes((prev) => {
        const updated = { ...prev, [fieldKey]: value };
        if (fieldKey === 'brand' && prev.brand !== value) {
          delete updated.model;
        }
        return updated;
      });
      closeBrowser();
    };

    return (
      <PostFlowPickerModal
        visible={!!activeOptionBrowser}
        onClose={closeBrowser}
        title={activeOptionBrowser.fieldLabel}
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
              onPress={() =>
                handleSelectOption(
                  activeOptionBrowser.fieldKey,
                  optionBrowserSearch.trim()
                )
              }
              activeOpacity={0.8}
            >
              <Ionicons
                name="add-circle"
                size={20}
                color={colors.textPrimary}
                style={{ marginRight: 10 }}
              />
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
                style={[
                  styles.locationOptionRow,
                  isSelected && styles.locationOptionRowSelected,
                ]}
                onPress={() =>
                  handleSelectOption(activeOptionBrowser.fieldKey, opt)
                }
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.locationOptionText,
                    isSelected && styles.locationOptionTextSelected,
                  ]}
                >
                  {opt}
                </Text>
                {isSelected && (
                  <Ionicons
                    name="checkmark-circle"
                    size={20}
                    color={colors.textPrimary}
                    style={{ marginLeft: 'auto' }}
                  />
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
    const closeSelect = () => {
      setActiveSelectField(null);
      if (reopenSpecsRef.current) {
        reopenSpecsRef.current = false;
        setShowSpecsSheet(true);
      }
    };

    return (
      <PostFlowPickerModal
        visible={!!activeSelectField}
        onClose={closeSelect}
        title={activeSelectField.label}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 30 }}
        >
          {(activeSelectField.options || []).map((opt) => {
            const isSelected = attributes[activeSelectField.key] === opt;
            return (
              <TouchableOpacity
                key={opt}
                style={[
                  styles.locationOptionRow,
                  isSelected && styles.locationOptionRowSelected,
                ]}
                onPress={() => {
                  triggerHaptic();
                  setAttributes((prev) => ({
                    ...prev,
                    [activeSelectField.key]: opt,
                  }));
                  closeSelect();
                }}
              >
                <Text
                  style={[
                    styles.locationOptionText,
                    isSelected && styles.locationOptionTextSelected,
                  ]}
                >
                  {opt}
                </Text>
                {isSelected && (
                  <Ionicons
                    name="checkmark-circle"
                    size={20}
                    color={colors.textPrimary}
                    style={{ marginLeft: 'auto' }}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </PostFlowPickerModal>
    );
  };

  const currentConditionLabel =
    CONDITION_PILLS.find((p) => p.key === condition)?.label || 'Choose';

  return (
    <View style={styles.root}>
      {/* FIXED MINIMALIST HEADER */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 50 : 16) },
        ]}
      >
        <TouchableOpacity
          onPress={() => {
            triggerHaptic();
            onBack();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {editMode ? 'Edit post' : 'New post'}
        </Text>
        <View style={{ width: 26 }} />
      </View>

      {/* SCROLLABLE OPEN CANVAS */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* CENTERED ROUNDED MEDIA PREVIEW */}
          <View style={styles.mediaPreviewWrap}>
            {isVideoPost ? (
              <TouchableOpacity
                style={styles.videoCoverBannerCard}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setShowCoverPicker(true);
                }}
                activeOpacity={0.9}
              >
                {localVideoCoverUri ? (
                  <Image
                    source={{ uri: localVideoCoverUri }}
                    style={styles.mediaCardFill}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.coverLoadingBox}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                )}

                <View style={styles.coverTopBadge}>
                  <Text style={styles.mediaBadgeText}>Preview</Text>
                </View>

                <View style={styles.editCoverPill}>
                  <Text style={styles.editCoverPillText}>Edit cover</Text>
                </View>
              </TouchableOpacity>
            ) : selectedPhotos.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: Math.round(SCREEN_WIDTH * 0.24),
                  gap: 10,
                }}
                snapToInterval={Math.round(SCREEN_WIDTH * 0.5) + 10}
                decelerationRate="fast"
              >
                {selectedPhotos.map((uri, idx) => (
                  <View key={idx} style={styles.multiMediaCard}>
                    <Image
                      source={{ uri }}
                      style={styles.mediaCardFill}
                      contentFit="cover"
                    />
                    <View style={styles.mediaBadge}>
                      <Text style={styles.mediaBadgeText}>
                        {idx + 1}/{selectedPhotos.length}
                      </Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <View style={styles.singleMediaCard}>
                <Image
                  source={{ uri: selectedPhotos[0] }}
                  style={styles.mediaCardFill}
                  contentFit="cover"
                />
              </View>
            )}
          </View>

          {/* BORDERLESS TITLE & DESCRIPTION DIRECTLY ON CANVAS */}
          <View style={styles.writingArea}>
            <TextInput
              style={styles.canvasTitleInput}
              placeholder="Add a title..."
              placeholderTextColor={colors.textMuted}
              value={title}
              onChangeText={(t) => setTitle(t.slice(0, 70))}
              maxLength={70}
              returnKeyType="next"
            />
            <TextInput
              style={styles.canvasDescInput}
              placeholder="Add a description..."
              placeholderTextColor={colors.textMuted}
              multiline
              value={description}
              onChangeText={setDescription}
            />
          </View>

          <View style={styles.divider} />

          {/* FLAT INSTAGRAM-STYLE ACTION ROWS */}
          <View style={styles.rowsContainer}>
            {/* 1. INLINE PRICE ROW */}
            <TouchableOpacity
              style={styles.listRow}
              activeOpacity={1}
              onPress={() => priceInputRef.current?.focus()}
            >
              <Ionicons
                name="pricetag-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Price</Text>
              <View style={styles.inlinePriceRight}>
                <TextInput
                  ref={priceInputRef}
                  style={styles.inlinePriceInput}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  value={priceTzs}
                  onChangeText={(val) => {
                    const clean = val.replace(/\D/g, '');
                    setPriceTzs(clean ? parseInt(clean, 10).toLocaleString() : '');
                  }}
                />
                <Text style={styles.inlinePriceCurrency}>TZS</Text>
              </View>
            </TouchableOpacity>

            {/* 2. NEGOTIABLE SWITCH */}
            <View style={styles.listRow}>
              <Ionicons
                name="swap-horizontal-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Negotiable</Text>
              <Switch
                value={isNegotiable}
                onValueChange={(v) => {
                  triggerHaptic();
                  setIsNegotiable(v);
                }}
                trackColor={{ false: colors.border, true: colors.primaryBg }}
                thumbColor={
                  Platform.OS === 'android'
                    ? isNegotiable
                      ? colors.primaryText
                      : '#FFFFFF'
                    : undefined
                }
              />
            </View>

            {/* 3. CATEGORY + SMART CHIPS UNDERNEATH */}
            <TouchableOpacity
              style={styles.listRow}
              onPress={() => {
                triggerHaptic();
                setCategorySearch('');
                setExpandedMainCatId(selectedCategory?.id || null);
                setShowCategoryPicker(true);
              }}
              activeOpacity={0.7}
            >
              <Ionicons
                name="grid-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Category</Text>
              <Text
                style={[
                  styles.rowValue,
                  !selectedSubcategory && styles.rowValuePlaceholder,
                ]}
                numberOfLines={1}
              >
                {selectedSubcategory?.label || 'Choose'}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </TouchableOpacity>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chipsScrollRow}
            >
              {quickCategoryChips.map((item) => {
                const isSelected =
                  selectedSubcategory?.id === item.subcategory.id;
                return (
                  <TouchableOpacity
                    key={item.subcategory.id}
                    style={[styles.chip, isSelected && styles.chipActive]}
                    onPress={() => {
                      if (isSelected) {
                        triggerHaptic();
                        setSelectedCategory(null);
                        setSelectedSubcategory(null);
                      } else {
                        handlePickCategoryPair(item.category, item.subcategory);
                      }
                    }}
                    activeOpacity={0.78}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected && styles.chipTextActive,
                      ]}
                    >
                      {item.isRecent
                        ? `Recent · ${item.subcategory.label}`
                        : item.subcategory.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* 4. LOCATION + QUICK HUB CHIPS UNDERNEATH */}
            <TouchableOpacity
              style={styles.listRow}
              onPress={() => {
                triggerHaptic();
                setShowLocationPicker(true);
              }}
              activeOpacity={0.7}
            >
              <Ionicons
                name="location-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Add location</Text>
              <Text
                style={[
                  styles.rowValue,
                  !location && styles.rowValuePlaceholder,
                ]}
                numberOfLines={1}
              >
                {location || 'Choose'}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </TouchableOpacity>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chipsScrollRow}
            >
              {quickLocations.map((loc) => {
                const active = location.toLowerCase() === loc.toLowerCase();
                return (
                  <TouchableOpacity
                    key={loc}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      triggerHaptic();
                      setLocation(loc);
                    }}
                    activeOpacity={0.78}
                  >
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                    >
                      {loc}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* 5. CONDITION + PILLS UNDERNEATH */}
            <View style={styles.listRow}>
              <Ionicons
                name="sparkles-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Condition</Text>
              <Text
                style={[
                  styles.rowValue,
                  !condition && styles.rowValuePlaceholder,
                ]}
                numberOfLines={1}
              >
                {currentConditionLabel}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chipsScrollRow}
            >
              {CONDITION_PILLS.map((pill) => {
                const active = condition === pill.key;
                return (
                  <TouchableOpacity
                    key={pill.key}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      triggerHaptic();
                      setCondition((prev) =>
                        prev === pill.key ? '' : pill.key
                      );
                    }}
                    activeOpacity={0.78}
                  >
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                    >
                      {pill.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* 6. ADD AUDIO + QUICK AUDIO CHIPS UNDERNEATH */}
            <TouchableOpacity
              style={styles.listRow}
              onPress={() => {
                triggerHaptic();
                setShowMusicPicker(true);
              }}
              activeOpacity={0.7}
            >
              <Ionicons
                name="musical-notes-outline"
                size={21}
                color={colors.textPrimary}
                style={styles.rowIcon}
              />
              <Text style={styles.rowLabel}>Add audio</Text>
              {selectedMusicTrack ? (
                <>
                  <Text style={styles.rowValue} numberOfLines={1}>
                    {selectedMusicTrack.title}
                  </Text>
                  <TouchableOpacity
                    onPress={(e) => {
                      e.stopPropagation?.();
                      triggerHaptic();
                      setSelectedMusicTrack(null);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={{ marginLeft: 6 }}
                  >
                    <Ionicons
                      name="close-circle"
                      size={18}
                      color={colors.textMuted}
                    />
                  </TouchableOpacity>
                </>
              ) : (
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.textMuted}
                />
              )}
            </TouchableOpacity>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chipsScrollRow}
            >
              {quickAudioTracks.map((track) => {
                const active = selectedMusicTrack?.id === track.id;
                return (
                  <TouchableOpacity
                    key={track.id}
                    style={[styles.audioChip, active && styles.chipActive]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedMusicTrack(
                        active
                          ? null
                          : { ...track, startTimeSec: 0, clipDurationSec: 15 }
                      );
                    }}
                    activeOpacity={0.78}
                  >
                    <Image
                      source={{ uri: track.artwork }}
                      style={styles.audioChipThumb}
                      contentFit="cover"
                    />
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                      numberOfLines={1}
                    >
                      {track.title} · {track.artist}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* 7. OPTIONAL SPECIFICATIONS ROW */}
            {selectedSubcategory && activeFields.length > 0 && (
              <>
                <View style={styles.divider} />
                <TouchableOpacity
                  style={styles.listRow}
                  onPress={() => {
                    triggerHaptic();
                    setShowSpecsSheet(true);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="options-outline"
                    size={21}
                    color={colors.textPrimary}
                    style={styles.rowIcon}
                  />
                  <Text style={styles.rowLabel}>Specifications</Text>
                  <Text
                    style={[
                      styles.rowValue,
                      filledSpecCount === 0 && styles.rowValuePlaceholder,
                    ]}
                  >
                    {filledSpecCount > 0
                      ? `${filledSpecCount} added`
                      : 'Optional'}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </>
            )}

            {/* 8. EDIT MODE ONLY: MARK AS SOLD SWITCH */}
            {editMode && (
              <>
                <View style={styles.divider} />
                <View style={styles.listRow}>
                  <Ionicons
                    name="checkmark-done-outline"
                    size={21}
                    color={colors.textPrimary}
                    style={styles.rowIcon}
                  />
                  <Text style={styles.rowLabel}>Mark as Sold</Text>
                  <Switch
                    value={listingStatus === 'sold'}
                    onValueChange={(v) => {
                      triggerHaptic();
                      setListingStatus(v ? 'sold' : 'active');
                    }}
                    trackColor={{ false: colors.border, true: '#DC2626' }}
                    thumbColor={
                      Platform.OS === 'android'
                        ? listingStatus === 'sold'
                          ? '#FFFFFF'
                          : '#FFFFFF'
                        : undefined
                    }
                  />
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* STICKY FIXED BOTTOM FOOTER */}
      <View
        style={[
          styles.footerBar,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        {editMode && onDeleteListing ? (
          <View style={styles.editActionsRow}>
            <TouchableOpacity
              style={[styles.editSaveBtn, isSubmitting && { opacity: 0.6 }]}
              onPress={() => void handleSubmit()}
              disabled={isSubmitting}
              activeOpacity={0.88}
            >
              {isSubmitting ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator
                    color={colors.primaryText}
                    style={{ marginRight: 8 }}
                  />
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
            style={[styles.primaryPostBtn, isSubmitting && { opacity: 0.6 }]}
            onPress={() => void handleSubmit()}
            disabled={isSubmitting}
            activeOpacity={0.88}
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : (
              <Text style={styles.primaryPostBtnText}>
                {editMode ? 'Save' : 'Post'}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      {renderCategoryPickerModal()}
      {renderLocationPickerModal()}
      {renderSpecsSheetModal()}
      {renderDynamicSelectModal()}
      {renderOptionBrowserModal()}

      <MusicPickerModal
        visible={showMusicPicker}
        onClose={() => setShowMusicPicker(false)}
        selectedTrack={selectedMusicTrack}
        onSelectTrack={setSelectedMusicTrack}
        heroImageUri={localVideoCoverUri || selectedPhotos[0]}
      />

      {isVideoPost && (
        <VideoCoverPickerModal
          inline={true}
          visible={showCoverPicker}
          videoUri={activeVideoSourceUri}
          currentCoverUri={localVideoCoverUri}
          onCancel={() => setShowCoverPicker(false)}
          onDone={(chosenUri) => {
            setLocalVideoCoverUri(chosenUri);
            onChangeVideoCoverUri?.(chosenUri);
            setShowCoverPicker(false);
          }}
        />
      )}

      {editMode && onDeleteListing && (
        <CenteredConfirmDialog
          inline={true}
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

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 10,
      backgroundColor: colors.bg,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    mediaPreviewWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: 6,
      paddingBottom: 8,
    },
    singleMediaCard: {
      width: Math.round(SCREEN_WIDTH * 0.48),
      height: Math.round(SCREEN_WIDTH * 0.56),
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: '#000000',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    videoCoverBannerCard: {
      width: Math.round(SCREEN_WIDTH * 0.42),
      aspectRatio: 9 / 15.5,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: '#18181B',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coverLoadingBox: {
      flex: 1,
      width: '100%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    coverTopBadge: {
      position: 'absolute',
      top: 10,
      left: 10,
      backgroundColor: 'rgba(0,0,0,0.62)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
    },
    editCoverPill: {
      position: 'absolute',
      bottom: 12,
      alignSelf: 'center',
      backgroundColor: 'rgba(15,23,42,0.78)',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'rgba(255,255,255,0.2)',
    },
    editCoverPillText: {
      color: '#FFFFFF',
      fontSize: 12.5,
      fontWeight: '700',
    },
    multiMediaCard: {
      width: Math.round(SCREEN_WIDTH * 0.5),
      height: Math.round(SCREEN_WIDTH * 0.58),
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: '#000000',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    mediaCardFill: {
      width: '100%',
      height: '100%',
    },
    mediaBadge: {
      position: 'absolute',
      top: 8,
      right: 8,
      backgroundColor: 'rgba(0,0,0,0.58)',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 10,
    },
    mediaBadgeText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '700',
    },
    writingArea: {
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 12,
    },
    canvasTitleInput: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
      paddingVertical: 4,
    },
    canvasDescInput: {
      fontSize: 14.5,
      color: colors.textPrimary,
      minHeight: 40,
      marginTop: 4,
      textAlignVertical: 'top',
      paddingVertical: 4,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginVertical: 4,
    },
    rowsContainer: {
      paddingHorizontal: 18,
    },
    listRow: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 6,
    },
    rowIcon: {
      width: 30,
    },
    rowLabel: {
      flex: 1,
      fontSize: 15.5,
      fontWeight: '500',
      color: colors.textPrimary,
    },
    rowValue: {
      maxWidth: SCREEN_WIDTH * 0.44,
      fontSize: 14.5,
      fontWeight: '500',
      color: colors.textSecondary,
      marginRight: 4,
      textAlign: 'right',
    },
    rowValuePlaceholder: {
      color: colors.textMuted,
    },
    inlinePriceRight: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      minWidth: 130,
    },
    inlinePriceInput: {
      minWidth: 90,
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
      textAlign: 'right',
      paddingVertical: 4,
    },
    inlinePriceCurrency: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
      marginLeft: 6,
    },
    chipsScrollRow: {
      flexDirection: 'row',
      gap: 8,
      paddingLeft: 30,
      paddingBottom: 10,
      paddingTop: 2,
    },
    chip: {
      backgroundColor: colors.inputBg,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    audioChip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      maxWidth: 210,
      gap: 7,
    },
    audioChipThumb: {
      width: 22,
      height: 22,
      borderRadius: 5,
    },
    chipActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    chipTextActive: {
      color: colors.primaryText,
    },
    footerBar: {
      paddingHorizontal: 16,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
      backgroundColor: colors.bg,
    },
    primaryPostBtn: {
      height: 50,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryPostBtnText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    editActionsRow: {
      flexDirection: 'row',
      gap: 12,
    },
    editSaveBtn: {
      flex: 1,
      height: 50,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    editSaveBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.primaryText,
    },
    editDeleteBtn: {
      flex: 1,
      height: 50,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.surface,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    editDeleteBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.danger,
    },
    specFieldWrap: {
      marginBottom: 14,
    },
    specFieldLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
      marginBottom: 6,
    },
    specPickerBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
    },
    specPickerValue: {
      flex: 1,
      fontSize: 14.5,
      fontWeight: '600',
      color: colors.textPrimary,
      marginRight: 8,
    },
    specPickerPlaceholder: {
      fontWeight: '400',
      color: colors.textMuted,
    },
    specTextInput: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
      fontSize: 14.5,
      color: colors.textPrimary,
    },
    specsDoneBtn: {
      marginTop: 8,
      height: 48,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    specsDoneBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.primaryText,
    },
    catGroupWrap: {
      marginBottom: 8,
    },
    catMainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    catMainRowSelected: {
      borderColor: colors.textPrimary,
    },
    catMainLabel: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    subCatCascadeBox: {
      paddingTop: 6,
      paddingLeft: 10,
      gap: 6,
    },
    subCatCard: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    subCatCardSelected: {
      borderColor: colors.textPrimary,
      backgroundColor: colors.inputBg,
    },
    subCatIconWrap: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.inputBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 10,
    },
    subCatIconWrapSelected: {
      backgroundColor: colors.primaryBg,
    },
    subCatLabel: {
      flex: 1,
      fontSize: 14.5,
      fontWeight: '600',
      color: colors.textPrimary,
      marginRight: 8,
    },
    subCatLabelSelected: {
      fontWeight: '700',
    },
    searchCatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 12,
      borderRadius: 12,
      marginBottom: 6,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surface,
    },
    searchCatRowSelected: {
      borderColor: colors.textPrimary,
      backgroundColor: colors.inputBg,
    },
    searchCatTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    searchCatTitleSelected: {
      fontWeight: '800',
    },
    searchCatParent: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 1,
    },
    emptySearchWrap: {
      alignItems: 'center',
      paddingVertical: 32,
    },
    emptySearchText: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    locationEmptyWrap: {
      alignItems: 'center',
      paddingVertical: 28,
      paddingHorizontal: 16,
    },
    locationEmptyText: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: 12,
    },
    customLocationBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    customLocationBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    locationOptionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 12,
      borderRadius: 12,
      marginBottom: 6,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    locationOptionRowSelected: {
      borderColor: colors.textPrimary,
      backgroundColor: colors.inputBg,
    },
    locationOptionIconWrap: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.inputBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    locationOptionIconWrapSelected: {
      backgroundColor: colors.primaryBg,
    },
    locationOptionText: {
      fontSize: 14.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    locationOptionTextSelected: {
      fontWeight: '700',
    },
    locationOptionSubText: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 1,
    },
    popularHubBadge: {
      marginLeft: 8,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    popularHubBadgeText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    customOptionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 12,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.textPrimary,
      marginBottom: 8,
    },
    customOptionText: {
      fontSize: 14.5,
      color: colors.textPrimary,
    },
  });
