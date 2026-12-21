import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StoryVideoLayer } from '../feed/StoryVideoLayer';
import { VideoTrimModal } from '../common/VideoTrimModal';
import {
  GalleryAlbumItem,
  GalleryGridAsset,
  INITIAL_GALLERY_PAGE_SIZE,
  PAGINATED_GALLERY_PAGE_SIZE,
  getCachedGallerySnapshot,
  loadCachedAlbums,
  mapLegacyAsset,
  prefetchGalleryThumbnails,
  updateGalleryRecentsCache,
} from '../../lib/media/galleryCache';

export type { GalleryGridAsset };

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_GAP = 1.5;
const GRID_TILE_SIZE = (SCREEN_WIDTH - GRID_GAP * 3) / 4;
const PREVIEW_HEIGHT = Math.round(SCREEN_WIDTH * 0.92);
const MAX_POST_PHOTOS = 10;

type PreviewFitMode = 'fill' | 'fit' | 'zoom';

type GridEntry =
  | { kind: 'camera'; id: '__camera__' }
  | { kind: 'asset'; id: string; asset: GalleryGridAsset };

interface CustomGalleryPickerProps {
  visible: boolean;
  mediaFilter?: 'photo' | 'video' | 'all';
  headerTitle?: string;
  singleSelect?: boolean;
  maxVideoDurationSec?: number;
  trimModeLabel?: string;
  existingPhotos: string[];
  existingVideoUri?: string | null;
  additiveMode?: boolean;
  onClose: () => void;
  onOpenCamera: () => void;
  onConfirmMedia: (payload: {
    photos: string[];
    videoUri: string | null;
    additive: boolean;
  }) => void;
}

const formatDurationBadge = (sec: number): string => {
  const whole = Math.max(1, Math.round(sec));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}:${m < 10 ? `0${m}` : m}:${s < 10 ? `0${s}` : s}`;
  }
  return `${m}:${s < 10 ? `0${s}` : s}`;
};

export const CustomGalleryPicker: React.FC<CustomGalleryPickerProps> = ({
  visible,
  mediaFilter = 'all',
  headerTitle,
  singleSelect = false,
  maxVideoDurationSec = 60,
  trimModeLabel = 'Post',
  existingPhotos,
  existingVideoUri = null,
  additiveMode = false,
  onClose,
  onOpenCamera,
  onConfirmMedia,
}) => {
  const insets = useSafeAreaInsets();
  const allowMultiSelect = !singleSelect && mediaFilter !== 'video';
  const initialSnapshot = useMemo(
    () => getCachedGallerySnapshot(mediaFilter),
    [mediaFilter]
  );

  const [hasPermission, setHasPermission] = useState<boolean | null>(
    initialSnapshot.isWarm && initialSnapshot.assets.length > 0 ? true : null
  );
  const [assets, setAssets] = useState<GalleryGridAsset[]>(initialSnapshot.assets);
  const [isLoading, setIsLoading] = useState(
    !(initialSnapshot.isWarm && initialSnapshot.assets.length > 0)
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(initialSnapshot.hasMore);
  const [albums, setAlbums] = useState<GalleryAlbumItem[]>(initialSnapshot.albums);
  const [selectedAlbum, setSelectedAlbum] = useState<GalleryAlbumItem | null>(null);
  const [showAlbumModal, setShowAlbumModal] = useState(false);

  const [isMultiSelect, setIsMultiSelect] = useState(false);
  const [selectedAssets, setSelectedAssets] = useState<GalleryGridAsset[]>(() =>
    !additiveMode && initialSnapshot.assets[0] ? [initialSnapshot.assets[0]] : []
  );
  const [focusedAsset, setFocusedAsset] = useState<GalleryGridAsset | null>(
    initialSnapshot.assets[0] || null
  );

  // Top Preview Framing: fit (full size default) | fill (1:1 crop) | zoom (1.35x)
  const [fitMode, setFitMode] = useState<PreviewFitMode>('fit');
  const [showFitModeLabel, setShowFitModeLabel] = useState(false);
  const [isDraggingPreview, setIsDraggingPreview] = useState(false);

  const [isResolvingNext, setIsResolvingNext] = useState(false);
  const [pendingTrimVideo, setPendingTrimVideo] = useState<{
    uri: string;
    durationMs?: number | null;
  } | null>(null);

  const endCursorRef = useRef<string | undefined>(initialSnapshot.endCursor);
  const loadGenRef = useRef(0);
  const resolvedUriCacheRef = useRef<Map<string, string>>(new Map());
  const fitLabelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Preview collapse/expand animation on grid scroll
  const previewAnimHeight = useRef(new Animated.Value(PREVIEW_HEIGHT)).current;
  const isCollapsedRef = useRef(false);
  const collapseCooldownUntilRef = useRef(0);
  const lastScrollYRef = useRef(0);

  // Draggable preview pan state
  const panX = useRef(new Animated.Value(0)).current;
  const panY = useRef(new Animated.Value(0)).current;
  const panValueRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });
  const panLimitsRef = useRef({ maxX: 0, maxY: 0 });

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const expandPreview = useCallback(() => {
    if (!isCollapsedRef.current) return;
    isCollapsedRef.current = false;
    collapseCooldownUntilRef.current = Date.now() + 340;
    Animated.timing(previewAnimHeight, {
      toValue: PREVIEW_HEIGHT,
      duration: 210,
      useNativeDriver: false,
    }).start();
  }, [previewAnimHeight]);

  const collapsePreview = useCallback(() => {
    if (isCollapsedRef.current) return;
    isCollapsedRef.current = true;
    collapseCooldownUntilRef.current = Date.now() + 340;
    Animated.timing(previewAnimHeight, {
      toValue: 0,
      duration: 210,
      useNativeDriver: false,
    }).start();
  }, [previewAnimHeight]);

  // Compute rendered image dimensions + drag limits based on asset dimensions & fitMode
  const previewMetrics = useMemo(() => {
    const natW = focusedAsset?.width && focusedAsset.width > 0 ? focusedAsset.width : 1080;
    const natH = focusedAsset?.height && focusedAsset.height > 0 ? focusedAsset.height : 1080;

    const containScale = Math.min(SCREEN_WIDTH / natW, PREVIEW_HEIGHT / natH);
    const coverScale = Math.max(SCREEN_WIDTH / natW, PREVIEW_HEIGHT / natH);

    let renderW = SCREEN_WIDTH;
    let renderH = PREVIEW_HEIGHT;

    if (fitMode === 'fit') {
      renderW = natW * containScale;
      renderH = natH * containScale;
    } else if (fitMode === 'zoom') {
      const zoomScale = coverScale * 1.35;
      renderW = natW * zoomScale;
      renderH = natH * zoomScale;
    } else {
      renderW = natW * coverScale;
      renderH = natH * coverScale;
    }

    // In 'fill' or 'zoom', keep overflowing parts draggable without exposing black gaps;
    // in 'fit', allow gentle repositioning within the frame so dragging works in any selected size.
    const maxX =
      fitMode === 'fit'
        ? Math.max(0, (SCREEN_WIDTH - renderW) / 2)
        : Math.max(0, (renderW - SCREEN_WIDTH) / 2);
    const maxY =
      fitMode === 'fit'
        ? Math.max(0, (PREVIEW_HEIGHT - renderH) / 2)
        : Math.max(0, (renderH - PREVIEW_HEIGHT) / 2);

    return { renderW, renderH, maxX, maxY };
  }, [focusedAsset?.width, focusedAsset?.height, fitMode]);

  panLimitsRef.current = { maxX: previewMetrics.maxX, maxY: previewMetrics.maxY };

  // Reset pan when focused asset changes; clamp pan smoothly when switching fitMode
  useEffect(() => {
    panValueRef.current = { x: 0, y: 0 };
    panX.setValue(0);
    panY.setValue(0);
  }, [focusedAsset?.id, panX, panY]);

  useEffect(() => {
    const clampedX = Math.max(-previewMetrics.maxX, Math.min(previewMetrics.maxX, panValueRef.current.x));
    const clampedY = Math.max(-previewMetrics.maxY, Math.min(previewMetrics.maxY, panValueRef.current.y));
    panValueRef.current = { x: clampedX, y: clampedY };
    panX.setValue(clampedX);
    panY.setValue(clampedY);
  }, [previewMetrics.maxX, previewMetrics.maxY, panX, panY]);

  const previewPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          panLimitsRef.current.maxX > 2 || panLimitsRef.current.maxY > 2,
        onMoveShouldSetPanResponder: (_, gs) =>
          (panLimitsRef.current.maxX > 2 || panLimitsRef.current.maxY > 2) &&
          (Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4),
        onPanResponderGrant: () => {
          panStartRef.current = { ...panValueRef.current };
          setIsDraggingPreview(true);
        },
        onPanResponderMove: (_, gs) => {
          const { maxX, maxY } = panLimitsRef.current;
          const nextX = Math.max(-maxX, Math.min(maxX, panStartRef.current.x + gs.dx));
          const nextY = Math.max(-maxY, Math.min(maxY, panStartRef.current.y + gs.dy));
          panValueRef.current = { x: nextX, y: nextY };
          panX.setValue(nextX);
          panY.setValue(nextY);
        },
        onPanResponderRelease: () => {
          setIsDraggingPreview(false);
        },
        onPanResponderTerminate: () => {
          setIsDraggingPreview(false);
        },
      }),
    [panX, panY]
  );

  const cycleFitMode = () => {
    triggerHaptic();
    setFitMode((prev) => (prev === 'fit' ? 'fill' : prev === 'fill' ? 'zoom' : 'fit'));
    setShowFitModeLabel(true);
    if (fitLabelTimerRef.current) clearTimeout(fitLabelTimerRef.current);
    fitLabelTimerRef.current = setTimeout(() => {
      setShowFitModeLabel(false);
    }, 1150);
  };

  useEffect(() => {
    return () => {
      if (fitLabelTimerRef.current) clearTimeout(fitLabelTimerRef.current);
    };
  }, []);

  const loadAssetsPage = useCallback(
    async (
      albumItem: GalleryAlbumItem | null,
      reset: boolean,
      silentBackground = false
    ) => {
      const myGen = ++loadGenRef.current;
      if (reset) {
        endCursorRef.current = undefined;
        setHasMore(true);
        if (!silentBackground) {
          setIsLoading(true);
        }
      } else {
        setIsLoadingMore(true);
      }

      try {
        const queryTypes: MediaLibrary.MediaTypeValue[] =
          mediaFilter === 'photo'
            ? ['photo']
            : mediaFilter === 'video'
            ? ['video']
            : ['photo', 'video'];

        const result = await MediaLibrary.getAssetsAsync({
          first: reset ? INITIAL_GALLERY_PAGE_SIZE : PAGINATED_GALLERY_PAGE_SIZE,
          after: reset ? undefined : endCursorRef.current,
          album: albumItem?.id,
          mediaType: queryTypes,
          sortBy: [['modificationTime', false]],
          resolveWithFullInfo: false,
        });

        if (myGen !== loadGenRef.current) return;

        const mapped = (result.assets || [])
          .map(mapLegacyAsset)
          .filter((item) => Boolean(item.previewUri));

        endCursorRef.current = result.endCursor;
        const nextHasMore = Boolean(result.hasNextPage);
        setHasMore(nextHasMore);

        setAssets((prev) => {
          if (reset) {
            if (!albumItem && mediaFilter === 'all') {
              updateGalleryRecentsCache(mapped, result.endCursor, nextHasMore);
            }
            return mapped;
          }
          const seen = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const m of mapped) {
            if (!seen.has(m.id)) {
              seen.add(m.id);
              merged.push(m);
            }
          }
          return merged;
        });

        if (reset) {
          prefetchGalleryThumbnails(mapped);
          const first = mapped[0] || null;
          setFocusedAsset((prevFocus) => {
            if (silentBackground && prevFocus && mapped.some((m) => m.id === prevFocus.id)) {
              return prevFocus;
            }
            return first;
          });
          setSelectedAssets((prevSel) => {
            if (prevSel.length > 0) return prevSel;
            if (additiveMode) return [];
            return first ? [first] : [];
          });
        }
      } catch (err) {
        console.warn('[CustomGallery] Load assets note:', err);
      } finally {
        if (myGen === loadGenRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [additiveMode, mediaFilter]
  );

  const initGallery = useCallback(
    async (silentIfCached = false) => {
      const snap = getCachedGallerySnapshot(mediaFilter);
      const alreadyHasCache =
        silentIfCached && snap.isWarm && snap.assets.length > 0 && !selectedAlbum;

      try {
        const existing = await MediaLibrary.getPermissionsAsync(false, ['photo', 'video']);
        let granted = existing.granted;
        if (!granted) {
          const req = await MediaLibrary.requestPermissionsAsync(false, ['photo', 'video']);
          granted = req.granted;
        }
        setHasPermission(granted);

        if (granted) {
          void loadAssetsPage(selectedAlbum, true, alreadyHasCache);
          void loadCachedAlbums().then((list) => {
            if (list.length > 0) setAlbums(list);
          });
        } else {
          setIsLoading(false);
        }
      } catch {
        setHasPermission(false);
        setIsLoading(false);
      }
    },
    [loadAssetsPage, selectedAlbum, mediaFilter]
  );

  useEffect(() => {
    if (!visible) return;
    isCollapsedRef.current = false;
    previewAnimHeight.setValue(PREVIEW_HEIGHT);
    lastScrollYRef.current = 0;
    setFitMode('fit');
    setIsMultiSelect(allowMultiSelect && additiveMode);

    const snap = getCachedGallerySnapshot(mediaFilter);
    if (snap.isWarm && snap.assets.length > 0 && !selectedAlbum) {
      setAssets(snap.assets);
      endCursorRef.current = snap.endCursor;
      setHasMore(snap.hasMore);
      if (snap.albums.length > 0) setAlbums(snap.albums);
      setHasPermission(true);
      setIsLoading(false);
      const first = snap.assets[0] || null;
      setFocusedAsset((prev) =>
        prev && snap.assets.some((a) => a.id === prev.id) ? prev : first
      );
      setSelectedAssets(additiveMode ? [] : first ? [first] : []);
    } else {
      setSelectedAssets([]);
      setFocusedAsset(null);
    }

    void initGallery(snap.isWarm && snap.assets.length > 0);
  }, [visible, additiveMode, mediaFilter, allowMultiSelect]);

  const handleToggleMultiSelect = () => {
    triggerHaptic();
    const next = !isMultiSelect;
    setIsMultiSelect(next);
    if (!next) {
      setSelectedAssets(focusedAsset ? [focusedAsset] : []);
    } else if (selectedAssets.length === 0 && focusedAsset) {
      setSelectedAssets([focusedAsset]);
    }
  };

  const handleTapAsset = (item: GalleryGridAsset) => {
    triggerHaptic();
    expandPreview();
    setFocusedAsset(item);

    if (!isMultiSelect) {
      setSelectedAssets([item]);
      return;
    }

    // Multi-select: allow selecting a video in one go (keeping up to 1 video alongside photos, or toggling it off)
    if (item.mediaType === 'video') {
      setSelectedAssets((prev) => {
        const exists = prev.some((p) => p.id === item.id);
        if (exists) {
          return prev.filter((p) => p.id !== item.id);
        }
        const photosOnly = prev.filter((p) => p.mediaType === 'image');
        return [item, ...photosOnly];
      });
      return;
    }

    setSelectedAssets((prev) => {
      const alreadyIdx = prev.findIndex((p) => p.id === item.id);
      if (alreadyIdx >= 0) {
        return prev.filter((p) => p.id !== item.id);
      }
      const existingVideo = prev.find((p) => p.mediaType === 'video');
      const photosOnly = prev.filter((p) => p.mediaType === 'image');
      const remainingSlots = additiveMode
        ? Math.max(1, MAX_POST_PHOTOS - existingPhotos.length)
        : MAX_POST_PHOTOS;
      if (photosOnly.length >= remainingSlots) {
        Alert.alert(
          'Limit Reached',
          `You can select up to ${MAX_POST_PHOTOS} photos per post.`
        );
        return prev;
      }
      return existingVideo
        ? [existingVideo, ...photosOnly, item]
        : [...photosOnly, item];
    });
  };

  const resolveUploadableUri = useCallback(async (asset: GalleryGridAsset): Promise<string> => {
    const cached = resolvedUriCacheRef.current.get(asset.id);
    if (cached) return cached;

    if (
      Platform.OS === 'android' &&
      asset.previewUri &&
      (asset.previewUri.startsWith('file://') || asset.previewUri.startsWith('content://'))
    ) {
      resolvedUriCacheRef.current.set(asset.id, asset.previewUri);
      return asset.previewUri;
    }

    try {
      const info = await MediaLibrary.getAssetInfoAsync(asset.id);
      const bestUri = info?.localUri || info?.uri || asset.previewUri;
      resolvedUriCacheRef.current.set(asset.id, bestUri);
      return bestUri;
    } catch {
      return asset.previewUri;
    }
  }, []);

  const handlePressNext = async () => {
    const picks =
      selectedAssets.length > 0
        ? selectedAssets
        : focusedAsset
        ? [focusedAsset]
        : [];
    if (picks.length === 0 || isResolvingNext) {
      Alert.alert('Select Media', 'Please select at least 1 photo or video.');
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsResolvingNext(true);
    try {
      const resolved = await Promise.all(
        picks.map(async (p) => ({
          ...p,
          uri: await resolveUploadableUri(p),
        }))
      );

      const pickedVideo = resolved.find((r) => r.mediaType === 'video') || null;
      const imageUris = resolved
        .filter((r) => r.mediaType === 'image')
        .map((r) => r.uri)
        .filter(Boolean);

      if (pickedVideo) {
        const durationMs = Math.round((pickedVideo.durationSec || 0) * 1000);
        if (durationMs > maxVideoDurationSec * 1000 + 500) {
          setPendingTrimVideo({
            uri: pickedVideo.uri,
            durationMs,
          });
          setIsResolvingNext(false);
          return;
        }
        onConfirmMedia({
          photos: additiveMode ? existingPhotos : imageUris,
          videoUri: pickedVideo.uri,
          additive: additiveMode,
        });
        return;
      }

      onConfirmMedia({
        photos: imageUris,
        videoUri: additiveMode ? existingVideoUri : null,
        additive: additiveMode,
      });
    } catch (err: any) {
      Alert.alert('Media Error', err?.message || 'Could not load selected media.');
    } finally {
      setIsResolvingNext(false);
    }
  };

  const handleFallbackSystemPicker = async () => {
    triggerHaptic();
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Needed', 'Please allow photo and video library access.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: allowMultiSelect,
        selectionLimit: allowMultiSelect ? MAX_POST_PHOTOS : 1,
        quality: 0.85,
        videoMaxDuration: 60,
      });
      if (!result.canceled && result.assets?.length) {
        const video = result.assets.find((a) => a.type === 'video');
        const images = result.assets
          .filter((a) => a.type !== 'video')
          .map((a) => a.uri);
        if (video) {
          if (video.duration && video.duration > maxVideoDurationSec * 1000 + 500) {
            setPendingTrimVideo({
              uri: video.uri,
              durationMs: video.duration,
            });
            return;
          }
          onConfirmMedia({
            photos: additiveMode ? existingPhotos : images,
            videoUri: video.uri,
            additive: additiveMode,
          });
        } else if (images.length > 0) {
          onConfirmMedia({
            photos: images,
            videoUri: additiveMode ? existingVideoUri : null,
            additive: additiveMode,
          });
        }
      }
    } catch (err: any) {
      Alert.alert('Gallery Error', err?.message || 'Could not open gallery.');
    }
  };

  const handleGridScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const prevY = lastScrollYRef.current;
    lastScrollYRef.current = y;

    if (y > 42 && y > prevY + 3 && !isCollapsedRef.current) {
      collapsePreview();
    } else if (
      y <= 4 &&
      isCollapsedRef.current &&
      Date.now() > collapseCooldownUntilRef.current
    ) {
      expandPreview();
    }
  };

  const gridData: GridEntry[] = useMemo(() => {
    const entries: GridEntry[] = [{ kind: 'camera', id: '__camera__' }];
    for (const a of assets) {
      entries.push({ kind: 'asset', id: a.id, asset: a });
    }
    return entries;
  }, [assets]);

  const canProceed = selectedAssets.length > 0 || Boolean(focusedAsset);
  const canDragPreview = previewMetrics.maxX > 2 || previewMetrics.maxY > 2;
  const fitBadgeLabel =
    fitMode === 'fill' ? 'Fill (Drag)' : fitMode === 'fit' ? 'Full Size' : 'Zoomed (Drag)';

  if (!visible) return null;

  return (
    <View style={styles.root}>
      {/* TOP INSTAGRAM HEADER: X | New post | Next (white) */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 14) },
        ]}
      >
        <TouchableOpacity
          onPress={() => {
            triggerHaptic();
            onClose();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={27} color="#FFFFFF" />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>
          {headerTitle ||
            (additiveMode
              ? 'Add photos'
              : mediaFilter === 'video'
              ? 'New video'
              : 'New post')}
        </Text>

        <TouchableOpacity
          onPress={() => void handlePressNext()}
          disabled={!canProceed || isResolvingNext}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          {isResolvingNext ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text
              style={[
                styles.headerNextText,
                !canProceed && styles.headerNextDisabled,
              ]}
            >
              Next
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {hasPermission === false ? (
        <View style={styles.permissionFallback}>
          <Ionicons
            name="images-outline"
            size={52}
            color="#94A3B8"
            style={{ marginBottom: 14 }}
          />
          <Text style={styles.permissionTitle}>Photos & Videos Access Required</Text>
          <Text style={styles.permissionSub}>
            Allow NIA to view your photos and videos to pick directly from your
            gallery, or use the camera.
          </Text>
          <TouchableOpacity
            style={styles.permPrimaryBtn}
            onPress={() => void initGallery(false)}
          >
            <Text style={styles.permPrimaryBtnText}>Allow Gallery Access</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.permSecondaryBtn}
            onPress={() => void handleFallbackSystemPicker()}
          >
            <Text style={styles.permSecondaryBtnText}>Browse System Photos</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.permSecondaryBtn, { marginTop: 10 }]}
            onPress={() => {
              triggerHaptic();
              onOpenCamera();
            }}
          >
            <Text style={styles.permSecondaryBtnText}>Open Camera</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {/* COLLAPSIBLE TOP LARGE FOCUSED PREVIEW WITH DRAG-TO-FRAME */}
          <Animated.View
            style={[styles.previewStage, { height: previewAnimHeight }]}
            {...previewPanResponder.panHandlers}
          >
            {focusedAsset ? (
              focusedAsset.mediaType === 'video' ? (
                <StoryVideoLayer
                  uri={focusedAsset.previewUri}
                  style={styles.previewVideoMedia}
                  contentFit={fitMode === 'fit' ? 'contain' : 'cover'}
                  paused={
                    !visible ||
                    Boolean(pendingTrimVideo) ||
                    showAlbumModal ||
                    isResolvingNext
                  }
                  muted={
                    !visible ||
                    Boolean(pendingTrimVideo) ||
                    showAlbumModal ||
                    isResolvingNext
                  }
                  loop={true}
                />
              ) : (
                <Animated.View
                  style={{
                    width: previewMetrics.renderW,
                    height: previewMetrics.renderH,
                    transform: [{ translateX: panX }, { translateY: panY }],
                  }}
                >
                  <Image
                    source={{ uri: focusedAsset.previewUri }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                    transition={80}
                  />
                </Animated.View>
              )
            ) : isLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <View style={styles.emptyPreviewBox}>
                <Ionicons name="images-outline" size={40} color="#64748B" />
                <Text style={styles.emptyPreviewText}>No media found</Text>
              </View>
            )}

            {/* Subtle 3x3 Alignment Grid while dragging */}
            {isDraggingPreview && (
              <View pointerEvents="none" style={styles.cropGridOverlay}>
                <View style={[styles.cropGridLineH, { top: '33.33%' }]} />
                <View style={[styles.cropGridLineH, { top: '66.66%' }]} />
                <View style={[styles.cropGridLineV, { left: '33.33%' }]} />
                <View style={[styles.cropGridLineV, { left: '66.66%' }]} />
              </View>
            )}

            {/* Bottom-left Zoom/Aspect Size Toggle + Drag Cue */}
            {focusedAsset && (
              <View style={styles.previewBottomLeftRow}>
                <TouchableOpacity
                  style={styles.ratioToggleBtn}
                  onPress={cycleFitMode}
                  activeOpacity={0.82}
                >
                  <Ionicons
                    name={fitMode === 'fit' ? 'contract-outline' : 'expand-outline'}
                    size={18}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>
                {(showFitModeLabel || canDragPreview) && (
                  <View style={styles.fitModePill}>
                    <Text style={styles.fitModePillText}>
                      {showFitModeLabel ? fitBadgeLabel : 'Drag to adjust'}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </Animated.View>

          {/* MIDDLE CONTROLS: Recents v | Select */}
          <View style={styles.controlsBar}>
            <TouchableOpacity
              style={styles.albumTrigger}
              onPress={() => {
                triggerHaptic();
                setShowAlbumModal(true);
              }}
              activeOpacity={0.75}
            >
              <Text style={styles.albumTriggerText} numberOfLines={1}>
                {selectedAlbum ? selectedAlbum.title : 'Recents'}
              </Text>
              <Ionicons
                name="chevron-down"
                size={16}
                color="#FFFFFF"
                style={{ marginLeft: 4 }}
              />
            </TouchableOpacity>

            {allowMultiSelect && (
              <TouchableOpacity
                style={[
                  styles.selectModeBtn,
                  isMultiSelect && styles.selectModeBtnActive,
                ]}
                onPress={handleToggleMultiSelect}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="layers-outline"
                  size={16}
                  color={isMultiSelect ? '#0F172A' : '#FFFFFF'}
                />
                <Text
                  style={[
                    styles.selectModeText,
                    isMultiSelect && styles.selectModeTextActive,
                  ]}
                >
                  {isMultiSelect && selectedAssets.length > 0
                    ? `Select (${selectedAssets.length})`
                    : 'Select'}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* 4-COLUMN GALLERY GRID */}
          <FlatList
            data={gridData}
            keyExtractor={(entry) => entry.id}
            numColumns={4}
            showsVerticalScrollIndicator={false}
            columnWrapperStyle={styles.gridRow}
            contentContainerStyle={{
              paddingBottom: Math.max(insets.bottom, 16) + 28,
              gap: GRID_GAP,
            }}
            scrollEventThrottle={16}
            onScroll={handleGridScroll}
            initialNumToRender={24}
            maxToRenderPerBatch={24}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            onEndReachedThreshold={0.45}
            onEndReached={() => {
              if (hasMore && !isLoading && !isLoadingMore) {
                void loadAssetsPage(selectedAlbum, false);
              }
            }}
            renderItem={({ item }) => {
              if (item.kind === 'camera') {
                return (
                  <TouchableOpacity
                    style={styles.cameraGridTile}
                    onPress={() => {
                      triggerHaptic();
                      onOpenCamera();
                    }}
                    activeOpacity={0.78}
                  >
                    <Ionicons name="camera-outline" size={30} color="#FFFFFF" />
                  </TouchableOpacity>
                );
              }

              const assetItem = item.asset;
              const selectedIndex = selectedAssets.findIndex(
                (s) => s.id === assetItem.id
              );
              const isSelected = selectedIndex >= 0;
              const isFocused = focusedAsset?.id === assetItem.id;

              return (
                <TouchableOpacity
                  style={styles.gridTile}
                  onPress={() => handleTapAsset(assetItem)}
                  activeOpacity={0.85}
                >
                  <Image
                    source={{ uri: assetItem.previewUri }}
                    style={styles.gridTileImg}
                    contentFit="cover"
                    recyclingKey={assetItem.id}
                  />

                  {isFocused && <View style={styles.focusedTileTint} />}

                  {assetItem.mediaType === 'video' && (
                    <View style={styles.videoDurationBadge}>
                      {assetItem.durationSec > 0 ? (
                        <Text style={styles.videoDurationText}>
                          {formatDurationBadge(assetItem.durationSec)}
                        </Text>
                      ) : (
                        <Ionicons name="videocam" size={11} color="#FFFFFF" />
                      )}
                    </View>
                  )}

                  {(isMultiSelect || isSelected) && (
                    <View
                      style={[
                        styles.selectionCircle,
                        isSelected && styles.selectionCircleActive,
                      ]}
                    >
                      {isSelected && (
                        <Text style={styles.selectionNumberText}>
                          {isMultiSelect ? selectedIndex + 1 : '✓'}
                        </Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            }}
            ListFooterComponent={
              isLoadingMore ? (
                <ActivityIndicator
                  size="small"
                  color="#94A3B8"
                  style={{ paddingVertical: 16 }}
                />
              ) : undefined
            }
          />
        </>
      )}

      {/* ALBUM SELECTOR MODAL */}
      <Modal
        visible={showAlbumModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowAlbumModal(false)}
      >
        <View style={styles.albumModalOverlay}>
          <TouchableOpacity
            style={styles.albumModalBackdrop}
            activeOpacity={1}
            onPress={() => setShowAlbumModal(false)}
          />
          <View
            style={[
              styles.albumSheet,
              { paddingBottom: Math.max(insets.bottom, 20) },
            ]}
          >
            <View style={styles.albumSheetHandle} />
            <Text style={styles.albumSheetTitle}>Select Album</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                style={[
                  styles.albumRow,
                  !selectedAlbum && styles.albumRowSelected,
                ]}
                onPress={() => {
                  triggerHaptic();
                  expandPreview();
                  setSelectedAlbum(null);
                  setShowAlbumModal(false);
                  void loadAssetsPage(null, true);
                }}
              >
                <Ionicons name="images-outline" size={20} color="#FFFFFF" />
                <Text style={styles.albumRowText}>Recents</Text>
                {!selectedAlbum && (
                  <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                )}
              </TouchableOpacity>

              {albums.map((alb) => {
                const active = selectedAlbum?.id === alb.id;
                return (
                  <TouchableOpacity
                    key={alb.id}
                    style={[styles.albumRow, active && styles.albumRowSelected]}
                    onPress={() => {
                      triggerHaptic();
                      expandPreview();
                      setSelectedAlbum(alb);
                      setShowAlbumModal(false);
                      void loadAssetsPage(alb, true);
                    }}
                  >
                    <Ionicons name="folder-outline" size={20} color="#CBD5E1" />
                    <Text style={styles.albumRowText} numberOfLines={1}>
                      {alb.title}
                    </Text>
                    <Text style={styles.albumCountText}>{alb.assetCount}</Text>
                    {active && (
                      <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <VideoTrimModal
        inline={true}
        visible={Boolean(pendingTrimVideo)}
        videoUri={pendingTrimVideo?.uri || null}
        initialDurationMs={pendingTrimVideo?.durationMs}
        maxDurationSec={maxVideoDurationSec}
        modeLabel={trimModeLabel}
        onCancel={() => setPendingTrimVideo(null)}
        onConfirm={(trimmedUri) => {
          setPendingTrimVideo(null);
          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
          onConfirmMedia({
            photos: additiveMode ? existingPhotos : [],
            videoUri: trimmedUri,
            additive: additiveMode,
          });
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#000000',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  headerNextText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  headerNextDisabled: {
    color: 'rgba(255,255,255,0.35)',
  },
  previewStage: {
    width: SCREEN_WIDTH,
    backgroundColor: '#0B0F17',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  previewVideoMedia: {
    width: '100%',
    height: '100%',
  },
  emptyPreviewBox: {
    alignItems: 'center',
    gap: 8,
  },
  emptyPreviewText: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '600',
  },
  cropGridOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cropGridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.42)',
  },
  cropGridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.42)',
  },
  previewBottomLeftRow: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ratioToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fitModePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
  },
  fitModePillText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
  },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#000000',
  },
  albumTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: SCREEN_WIDTH * 0.55,
  },
  albumTriggerText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  selectModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#1E293B',
  },
  selectModeBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  selectModeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  selectModeTextActive: {
    color: '#0F172A',
  },
  gridRow: {
    gap: GRID_GAP,
  },
  cameraGridTile: {
    width: GRID_TILE_SIZE,
    height: GRID_TILE_SIZE,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridTile: {
    width: GRID_TILE_SIZE,
    height: GRID_TILE_SIZE,
    backgroundColor: '#111827',
    position: 'relative',
  },
  gridTileImg: {
    width: '100%',
    height: '100%',
  },
  focusedTileTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  videoDurationBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  videoDurationText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  selectionCircle: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionCircleActive: {
    backgroundColor: '#38BDF8',
    borderColor: '#FFFFFF',
  },
  selectionNumberText: {
    color: '#0F172A',
    fontSize: 11.5,
    fontWeight: '800',
  },
  permissionFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  permissionTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },
  permissionSub: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 22,
  },
  permPrimaryBtn: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 13,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
    marginBottom: 10,
  },
  permPrimaryBtnText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '700',
  },
  permSecondaryBtn: {
    borderWidth: 1,
    borderColor: '#334155',
    paddingVertical: 13,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
  },
  permSecondaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  albumModalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  albumModalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  albumSheet: {
    backgroundColor: '#111827',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '65%',
  },
  albumSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#334155',
    alignSelf: 'center',
    marginBottom: 12,
  },
  albumSheetTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
  },
  albumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  albumRowSelected: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  albumRowText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  albumCountText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600',
  },
});
