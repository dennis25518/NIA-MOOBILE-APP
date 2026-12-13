import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';

export const MEDIA_MIN_RATIO = 0.75; // 4:3 landscape floor so wide images don't clip sides heavily
export const MEDIA_MAX_PHOTO_RATIO = 1.25; // Instagram 4:5 portrait photo ceiling
export const MEDIA_MAX_VIDEO_RATIO = 1.38; // Instagram tall feed/detail video ceiling

const STORAGE_KEY = '@nia_media_ratios_v1';
const MAX_CACHE_ENTRIES = 500;

const mediaRatioCache = new Map<string, number>();
const backfilledIds = new Set<string>();

let hydratePromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

export const clampRatioValue = (ratio: number, isVideo: boolean): number | null => {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return null;
  }
  const maxRatio = isVideo ? MEDIA_MAX_VIDEO_RATIO : MEDIA_MAX_PHOTO_RATIO;
  return Math.max(MEDIA_MIN_RATIO, Math.min(maxRatio, ratio));
};

export const clampMediaRatio = (
  naturalWidth: number,
  naturalHeight: number,
  isVideo: boolean
): number | null => {
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) {
    return null;
  }
  return clampRatioValue(naturalHeight / naturalWidth, isVideo);
};

const schedulePersist = () => {
  if (persistTimer) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const obj: Record<string, number> = {};
      mediaRatioCache.forEach((value, key) => {
        obj[key] = value;
      });
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(obj)).catch(() => {});
    } catch {}
  }, 600);
};

export const hydrateMediaRatioCache = (): Promise<void> => {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      for (const [key, val] of Object.entries(parsed)) {
        const num = Number(val);
        if (
          typeof key === 'string' &&
          key.length > 0 &&
          Number.isFinite(num) &&
          num >= MEDIA_MIN_RATIO &&
          num <= MEDIA_MAX_VIDEO_RATIO &&
          !mediaRatioCache.has(key)
        ) {
          if (mediaRatioCache.size >= MAX_CACHE_ENTRIES) {
            const firstKey = mediaRatioCache.keys().next().value;
            if (firstKey) mediaRatioCache.delete(firstKey);
          }
          mediaRatioCache.set(key, num);
        }
      }
    } catch {}
  })();
  return hydratePromise;
};

export const getCachedMediaRatio = (key: string | null | undefined): number | undefined => {
  if (!key) return undefined;
  return mediaRatioCache.get(key);
};

export const setCachedMediaRatio = (key: string | null | undefined, ratio: number): void => {
  if (!key || !Number.isFinite(ratio) || ratio <= 0) return;
  const existing = mediaRatioCache.get(key);
  if (existing !== undefined && Math.abs(existing - ratio) <= 0.001) {
    return;
  }
  if (mediaRatioCache.size >= MAX_CACHE_ENTRIES && !mediaRatioCache.has(key)) {
    const firstKey = mediaRatioCache.keys().next().value;
    if (firstKey) {
      mediaRatioCache.delete(firstKey);
    }
  }
  mediaRatioCache.set(key, ratio);
  schedulePersist();
};

export const getListingStoredMediaRatio = (listing: any): number | null => {
  if (!listing) return null;
  const isVideo = Boolean(listing?.media_type === 'video' && listing?.video_url);
  const direct = Number(listing?.media_aspect_ratio);
  if (Number.isFinite(direct) && direct > 0) {
    return clampRatioValue(direct, isVideo);
  }
  const nested = Number(listing?.attributes?.media_aspect_ratio);
  if (Number.isFinite(nested) && nested > 0) {
    return clampRatioValue(nested, isVideo);
  }
  return null;
};

export const getListingPrimaryMediaKey = (listing: any): string => {
  if (!listing) return '';
  const isVideo = Boolean(listing?.media_type === 'video' && listing?.video_url);
  const firstImage =
    Array.isArray(listing?.images) && listing.images.length > 0
      ? listing.images[0]
      : listing?.image_url || '';
  return isVideo
    ? (listing?.thumbnail_url || firstImage || listing?.video_url || '')
    : firstImage;
};

export const backfillListingMediaRatio = (
  listingId: string | number | null | undefined,
  ratio: number
): void => {
  if (!listingId || !Number.isFinite(ratio) || ratio <= 0) return;
  const idStr = String(listingId);
  if (!idStr || backfilledIds.has(idStr)) return;
  backfilledIds.add(idStr);

  void (async () => {
    try {
      await supabase.rpc('backfill_listing_media_ratio', {
        p_listing_id: idStr,
        p_ratio: Number(ratio.toFixed(3)),
      });
    } catch {}
  })();
};
