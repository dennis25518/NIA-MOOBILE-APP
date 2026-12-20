import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library/legacy';

export interface GalleryGridAsset {
  id: string;
  previewUri: string;
  mediaType: 'image' | 'video';
  durationSec: number;
  width: number;
  height: number;
}

export interface GalleryAlbumItem {
  id: string;
  title: string;
  assetCount: number;
}

export const INITIAL_GALLERY_PAGE_SIZE = 40;
export const PAGINATED_GALLERY_PAGE_SIZE = 48;

interface GalleryCacheState {
  assets: GalleryGridAsset[];
  endCursor: string | undefined;
  hasMore: boolean;
  albums: GalleryAlbumItem[];
  lastLoadedAt: number;
}

const cache: GalleryCacheState = {
  assets: [],
  endCursor: undefined,
  hasMore: true,
  albums: [],
  lastLoadedAt: 0,
};

let inflightWarmup: Promise<GalleryGridAsset[]> | null = null;
let inflightAlbums: Promise<GalleryAlbumItem[]> | null = null;

/**
 * Normalizes expo-media-library/legacy video duration into clean seconds.
 * Strict guard: images return 0, and unrealistic outliers (> 24h) are clamped out
 * so broken MediaStore OEM values (e.g. "306:06" on screenshots) never appear.
 */
export const sanitizeAssetDurationSec = (
  mediaType: MediaLibrary.MediaTypeValue | string,
  rawDuration: number | null | undefined
): number => {
  if (mediaType !== 'video') return 0;
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return 0;
  }
  if (rawDuration > 86400) {
    // Guard against OEM millisecond leakage if a device returns raw ms > 24h
    const maybeSec = rawDuration / 1000;
    return maybeSec > 0 && maybeSec <= 86400 ? maybeSec : 0;
  }
  return rawDuration;
};

export const mapLegacyAsset = (asset: MediaLibrary.Asset): GalleryGridAsset => {
  const isVideo = asset.mediaType === 'video';
  return {
    id: asset.id,
    previewUri: asset.uri,
    mediaType: isVideo ? 'video' : 'image',
    durationSec: sanitizeAssetDurationSec(asset.mediaType, asset.duration),
    width: typeof asset.width === 'number' && asset.width > 0 ? asset.width : 1080,
    height: typeof asset.height === 'number' && asset.height > 0 ? asset.height : 1080,
  };
};

export const getCachedGallerySnapshot = (
  mediaFilter: 'all' | 'photo' | 'video' = 'all'
) => {
  const filteredAssets =
    mediaFilter === 'photo'
      ? cache.assets.filter((a) => a.mediaType === 'image')
      : mediaFilter === 'video'
      ? cache.assets.filter((a) => a.mediaType === 'video')
      : cache.assets;
  return {
    assets: filteredAssets,
    endCursor: mediaFilter === 'all' ? cache.endCursor : undefined,
    hasMore: mediaFilter === 'all' ? cache.hasMore : true,
    albums: cache.albums,
    isWarm: cache.assets.length > 0,
  };
};

export const prefetchGalleryThumbnails = (items: GalleryGridAsset[]) => {
  try {
    const uris = items
      .slice(0, 24)
      .map((a) => a.previewUri)
      .filter((u): u is string => Boolean(u));
    if (uris.length > 0) {
      Image.prefetch(uris, 'memory-disk').catch(() => {});
    }
  } catch {}
};

/**
 * Fetches recent photos & videos without prompting the user.
 * Safe to invoke on app launch or when opening the "+" Create sheet.
 */
export const warmGalleryCache = async (force = false): Promise<GalleryGridAsset[]> => {
  const ageMs = Date.now() - cache.lastLoadedAt;
  if (!force && cache.assets.length > 0 && ageMs < 15000) {
    return cache.assets;
  }
  if (inflightWarmup) return inflightWarmup;

  inflightWarmup = (async () => {
    try {
      const perm = await MediaLibrary.getPermissionsAsync(false, ['photo', 'video']);
      if (!perm.granted) {
        return cache.assets;
      }

      const page = await MediaLibrary.getAssetsAsync({
        first: INITIAL_GALLERY_PAGE_SIZE,
        mediaType: ['photo', 'video'],
        sortBy: [['modificationTime', false]],
        resolveWithFullInfo: false,
      });

      const mapped = (page.assets || [])
        .map(mapLegacyAsset)
        .filter((item) => Boolean(item.previewUri));

      cache.assets = mapped;
      cache.endCursor = page.endCursor;
      cache.hasMore = Boolean(page.hasNextPage);
      cache.lastLoadedAt = Date.now();

      prefetchGalleryThumbnails(mapped);
      void loadCachedAlbums();
      return mapped;
    } catch {
      return cache.assets;
    } finally {
      inflightWarmup = null;
    }
  })();

  return inflightWarmup;
};

export const loadCachedAlbums = async (force = false): Promise<GalleryAlbumItem[]> => {
  if (!force && cache.albums.length > 0) {
    return cache.albums;
  }
  if (inflightAlbums) return inflightAlbums;

  inflightAlbums = (async () => {
    try {
      const perm = await MediaLibrary.getPermissionsAsync(false, ['photo', 'video']);
      if (!perm.granted) return cache.albums;

      const list = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
      const cleaned: GalleryAlbumItem[] = (list || [])
        .filter((a) => a?.title && a.title.trim().length > 0 && (a.assetCount ?? 0) > 0)
        .map((a) => ({
          id: a.id,
          title: a.title.trim(),
          assetCount: a.assetCount || 0,
        }))
        .sort((a, b) => b.assetCount - a.assetCount || a.title.localeCompare(b.title));

      cache.albums = cleaned;
      return cleaned;
    } catch {
      return cache.albums;
    } finally {
      inflightAlbums = null;
    }
  })();

  return inflightAlbums;
};

export const updateGalleryRecentsCache = (
  assets: GalleryGridAsset[],
  endCursor: string | undefined,
  hasMore: boolean
) => {
  cache.assets = assets;
  cache.endCursor = endCursor;
  cache.hasMore = hasMore;
  cache.lastLoadedAt = Date.now();
};
