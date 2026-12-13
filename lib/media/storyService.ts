import { Platform } from 'react-native';
import { Image } from 'expo-image';
import { supabase } from '../core/supabase';
import { sanitizeDisplayName } from '../core/textNormalize';
import { BUCKET_NAME, toArrayBuffer, extractStorageErrorMessage } from '../media/sellerStorage';
import { compressImage, uriToUint8Array } from '../media/imageCompression';
import { uploadMediaToR2, inferVideoMimeType } from '../media/r2UploadService';
import { compressVideoForUpload, generateVideoThumbnail } from '../media/videoCompression';
import { prewarmVideo } from '../media/videoPlayerPool';
import { StoryItem } from '../../components/feed/StoryViewerModal';
import { StoryOverlayItem } from '../../components/feed/StoryOverlayCanvas';
import { MusicTrack } from '../media/musicService';

export interface StoryGroup {
  sellerId: string;
  sellerName: string;
  sellerAvatar?: string | null;
  stories: StoryItem[];
  latestCreatedAt: string;
  hasUnseen: boolean;
}

export interface StoryViewerProfile {
  viewerId: string;
  fullName: string;
  avatarUrl?: string | null;
  isVerified?: boolean;
  location?: string | null;
  viewedAt: string;
  seller?: any;
}

/**
 * Uploads story media:
 * - Video stories go directly to Cloudflare R2 (nia-videos/stories/<userId>/...) with 24h auto-delete lifecycle.
 * - Image stories are compressed to WebP and uploaded to Supabase Storage (NIA-ASSETS/stories/<sellerId>/...).
 * If the URI is already an https:// URL (e.g. Repost-to-Story listing image), returns it directly.
 */
export async function uploadStoryMedia(
  uri: string,
  sellerId: string,
  mediaType: 'image' | 'video' = 'image',
  callbacks?: {
    onStage?: (stage: string) => void;
    onProgress?: (pct: number) => void;
  }
): Promise<string> {
  if (!uri || /^https?:\/\//i.test(uri)) {
    callbacks?.onProgress?.(90);
    return uri;
  }

  if (mediaType === 'video') {
    callbacks?.onStage?.('Optimizing story video...');
    const optimizedUri = await compressVideoForUpload(uri, {
      maxSize: 720,
      onProgress: (p) => {
        callbacks?.onProgress?.(Math.round(p * 40));
      },
    });
    callbacks?.onStage?.('Uploading story video...');
    const { contentType, fileExt } = inferVideoMimeType(optimizedUri);
    return uploadMediaToR2({
      localUri: optimizedUri,
      folder: 'stories',
      contentType,
      fileExt,
      maxSizeBytes: 35 * 1024 * 1024,
      onProgress: (pct) => {
        callbacks?.onProgress?.(40 + Math.round(pct * 0.52));
      },
    });
  }

  callbacks?.onStage?.('Optimizing story photo...');
  callbacks?.onProgress?.(20);

  const compressed = await compressImage(uri, {
    maxDimension: 1280,
    quality: 0.82,
    format: Platform.OS === 'ios' ? 'jpeg' : 'webp',
  });
  callbacks?.onProgress?.(35);

  // Primary: Upload 24h story images to Cloudflare R2 stories/ (auto-deleted after 24h, zero egress fees)
  try {
    callbacks?.onStage?.('Uploading story photo...');
    return await uploadMediaToR2({
      localUri: compressed.uri,
      folder: 'stories',
      contentType: compressed.mimeType,
      fileExt: compressed.extension,
      maxSizeBytes: 15 * 1024 * 1024,
      onProgress: (pct) => {
        callbacks?.onProgress?.(35 + Math.round(pct * 0.55));
      },
    });
  } catch (r2Err: any) {
    console.warn('[storyService] R2 image upload failed, falling back to Supabase Storage:', r2Err?.message || r2Err);
  }

  callbacks?.onStage?.('Uploading story photo...');
  callbacks?.onProgress?.(55);

  const filename = `story-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${compressed.extension}`;
  const path = `stories/${sellerId || 'user'}/${filename}`;

  const bytes = await uriToUint8Array(compressed.uri, compressed.base64);
  if (!bytes || bytes.byteLength === 0) {
    throw new Error('Could not read story image data for upload.');
  }

  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(path, toArrayBuffer(bytes), {
      contentType: compressed.mimeType,
      cacheControl: '86400',
      upsert: true,
    });

  if (error) {
    const detailedMsg = await extractStorageErrorMessage(error, 'Failed to upload story image.');
    console.warn('[storyService] Storage upload error:', detailedMsg);
    throw new Error(detailedMsg);
  }

  const { data: publicUrlData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
  const publicUrl = publicUrlData?.publicUrl;
  if (!publicUrl || !/^https?:\/\//i.test(publicUrl)) {
    throw new Error('Story upload did not return a valid public URL.');
  }

  return publicUrl;
}

async function uploadStoryVideoThumbnail(localVideoUri: string): Promise<string | null> {
  if (!localVideoUri || /^https?:\/\//i.test(localVideoUri)) {
    return null;
  }

  try {
    const localThumbUri = await generateVideoThumbnail(localVideoUri);
    if (!localThumbUri) return null;

    const clean = localThumbUri.toLowerCase().split('?')[0];
    let contentType = 'image/jpeg';
    let fileExt = 'jpg';
    if (clean.endsWith('.webp')) {
      contentType = 'image/webp';
      fileExt = 'webp';
    } else if (clean.endsWith('.png')) {
      contentType = 'image/png';
      fileExt = 'png';
    }

    return await uploadMediaToR2({
      localUri: localThumbUri,
      folder: 'stories',
      contentType,
      fileExt,
      maxSizeBytes: 5 * 1024 * 1024,
    });
  } catch (err) {
    console.warn('[storyService] Video story thumbnail upload note:', err);
    return null;
  }
}

function mapDbRowToStoryItem(row: any, currentUserId?: string | null): StoryItem {
  const sellerObj = row.sellers || {};
  const linkedListingObj = row.listings || null;
  const rawUrl = String(row.media_url || '').toLowerCase().split('?')[0];
  const isVideo =
    row.media_type === 'video' ||
    rawUrl.endsWith('.mp4') ||
    rawUrl.endsWith('.mov') ||
    rawUrl.endsWith('.webm');
  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    sellerName: sanitizeDisplayName(sellerObj.full_name, 'Nia Member'),
    sellerAvatar: sellerObj.avatar_url || null,
    sellerPhone: sellerObj.phone || sellerObj.whatsapp_phone || linkedListingObj?.sellers?.phone || null,
    mediaUri: row.media_url,
    thumbnailUrl: row.thumbnail_url || null,
    mediaType: isVideo ? 'video' : 'image',
    caption: row.caption || undefined,
    musicTrack: (row.music_track as MusicTrack) || null,
    linkedListing: linkedListingObj,
    isRepostCard: Boolean(row.is_repost_card),
    repostStyle: row.repost_style === 'minimal' ? 'minimal' : 'framed',
    overlays: Array.isArray(row.overlays) ? (row.overlays as StoryOverlayItem[]) : [],
    createdAt: row.created_at || new Date().toISOString(),
    viewsCount: Number(row.views_count || 0),
    isOwnStory: Boolean(currentUserId && String(row.seller_id) === String(currentUserId)),
  };
}

/**
 * Publishes a real 24-hour story to Cloudflare R2 (video) or Supabase Storage (image) + public.stories.
 */
export async function publishStoryToDb(params: {
  sellerId: string;
  sellerName: string;
  sellerAvatar?: string | null;
  localMediaUri: string;
  mediaType?: 'image' | 'video';
  caption?: string;
  musicTrack?: MusicTrack | null;
  linkedListing?: any | null;
  isRepostCard?: boolean;
  repostStyle?: 'framed' | 'minimal';
  overlays?: StoryOverlayItem[];
  onStage?: (stage: string) => void;
  onProgress?: (pct: number) => void;
  throwOnError?: boolean;
}): Promise<StoryItem | null> {
  const {
    sellerId,
    sellerName,
    sellerAvatar,
    localMediaUri,
    mediaType = 'image',
    caption,
    musicTrack,
    linkedListing,
    isRepostCard = false,
    repostStyle = 'framed',
    overlays = [],
    onStage,
    onProgress,
    throwOnError = false,
  } = params;

  try {
    const [publicMediaUrl, publicThumbnailUrl] = await Promise.all([
      uploadStoryMedia(localMediaUri, sellerId, mediaType, {
        onStage,
        onProgress,
      }),
      mediaType === 'video'
        ? uploadStoryVideoThumbnail(localMediaUri)
        : Promise.resolve<string | null>(null),
    ]);
    onStage?.('Publishing story...');
    onProgress?.(95);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const selectClause =
      '*, sellers:seller_id (id, full_name, avatar_url, is_verified, bio, category), listings:linked_listing_id (*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category))';

    const baseRow = {
      seller_id: sellerId,
      media_url: publicMediaUrl,
      media_type: mediaType,
      caption: caption?.trim() || null,
      music_track: musicTrack || null,
      linked_listing_id: linkedListing?.id ? String(linkedListing.id) : null,
      is_repost_card: isRepostCard,
      repost_style: repostStyle,
      expires_at: expiresAt,
    };

    const initialPayload: Record<string, any> = {
      ...baseRow,
      overlays,
      ...(publicThumbnailUrl ? { thumbnail_url: publicThumbnailUrl } : {}),
    };

    let { data, error } = await supabase
      .from('stories')
      .insert(initialPayload)
      .select(selectClause)
      .single();

    // Graceful fallback if public.stories doesn't have optional overlays or thumbnail_url columns yet
    if (error) {
      const errMsg = String(error.message || '').toLowerCase();
      if (errMsg.includes('overlays') || errMsg.includes('thumbnail_url')) {
        const retryPayload: Record<string, any> = { ...baseRow };
        if (!errMsg.includes('overlays')) {
          retryPayload.overlays = overlays;
        }
        if (publicThumbnailUrl && !errMsg.includes('thumbnail_url')) {
          retryPayload.thumbnail_url = publicThumbnailUrl;
        }
        const retry = await supabase
          .from('stories')
          .insert(retryPayload)
          .select(selectClause)
          .single();
        data = retry.data;
        error = retry.error;
      }
    }

    if (error || !data) {
      console.warn('[storyService] publishStoryToDb error:', error?.message);
      if (throwOnError) {
        throw new Error(error?.message || 'Could not save your story.');
      }
      return null;
    }

    const mapped = mapDbRowToStoryItem(data, sellerId);
    if (!mapped.thumbnailUrl && publicThumbnailUrl) {
      mapped.thumbnailUrl = publicThumbnailUrl;
    }
    if ((!mapped.overlays || mapped.overlays.length === 0) && overlays.length > 0) {
      mapped.overlays = overlays;
    }
    if (!mapped.sellerName || mapped.sellerName === 'Nia Member') {
      mapped.sellerName = sellerName;
    }
    if (!mapped.sellerAvatar && sellerAvatar) {
      mapped.sellerAvatar = sellerAvatar;
    }
    if (!mapped.linkedListing && linkedListing) {
      mapped.linkedListing = linkedListing;
    }

    if (mapped.mediaType === 'video' && !mapped.isRepostCard) {
      prewarmVideo(mapped.mediaUri);
      if (mapped.thumbnailUrl) {
        Image.prefetch(mapped.thumbnailUrl).catch(() => {});
      }
    } else if (mapped.mediaUri) {
      Image.prefetch(mapped.mediaUri).catch(() => {});
    }

    return mapped;
  } catch (err) {
    console.warn('[storyService] publishStoryToDb exception:', err);
    if (throwOnError) {
      throw err;
    }
    return null;
  }
}

/**
 * Fetches all active (non-expired, 24h) stories from Supabase,
 * separated into `ownStories` and per-seller grouped `communityGroups`
 * (prioritizing followed accounts first, with unseen rings highlighted).
 */
export async function fetchActiveStories(
  currentUserId?: string | null,
  followedSellerIds: string[] = []
): Promise<{
  ownStories: StoryItem[];
  communityGroups: StoryGroup[];
  viewedStoryIds: string[];
}> {
  try {
    const nowIso = new Date().toISOString();

    const [storiesRes, viewsRes] = await Promise.all([
      supabase
        .from('stories')
        .select(
          '*, sellers:seller_id (id, full_name, avatar_url, is_verified, phone, whatsapp_phone, bio, category), listings:linked_listing_id (*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category))'
        )
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: false })
        .limit(120),
      currentUserId
        ? supabase.from('story_views').select('story_id').eq('viewer_id', currentUserId)
        : Promise.resolve({ data: [] as any[], error: null }),
    ]);

    if (storiesRes.error || !storiesRes.data) {
      return { ownStories: [], communityGroups: [], viewedStoryIds: [] };
    }

    const viewedSet = new Set<string>(
      (viewsRes.data || []).map((v: any) => String(v.story_id)).filter(Boolean)
    );

    const ownStories: StoryItem[] = [];
    const groupMap = new Map<string, StoryGroup>();

    for (const row of storiesRes.data) {
      if (!row?.media_url || !/^https?:\/\//i.test(String(row.media_url))) {
        continue;
      }
      const item = mapDbRowToStoryItem(row, currentUserId);
      if (currentUserId && item.sellerId === String(currentUserId)) {
        ownStories.push(item);
        continue;
      }

      const existing = groupMap.get(item.sellerId);
      const isUnseen = !viewedSet.has(item.id);
      if (existing) {
        existing.stories.push(item);
        if (item.createdAt > existing.latestCreatedAt) {
          existing.latestCreatedAt = item.createdAt;
        }
        if (isUnseen) existing.hasUnseen = true;
      } else {
        groupMap.set(item.sellerId, {
          sellerId: item.sellerId,
          sellerName: item.sellerName,
          sellerAvatar: item.sellerAvatar,
          stories: [item],
          latestCreatedAt: item.createdAt,
          hasUnseen: isUnseen,
        });
      }
    }

    const followedSet = new Set(followedSellerIds);
    const communityGroups = Array.from(groupMap.values()).sort((a, b) => {
      // 1. Unseen stories first
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      // 2. Followed accounts before discovery accounts
      const aFol = followedSet.has(a.sellerId);
      const bFol = followedSet.has(b.sellerId);
      if (aFol !== bFol) return aFol ? -1 : 1;
      // 3. Most recent story first
      return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
    });

    return {
      ownStories,
      communityGroups,
      viewedStoryIds: Array.from(viewedSet),
    };
  } catch (err) {
    console.warn('[storyService] fetchActiveStories exception:', err);
    return { ownStories: [], communityGroups: [], viewedStoryIds: [] };
  }
}

/**
 * Records a unique story view in public.story_views (trigger auto-increments views_count).
 */
export async function markStoryViewed(storyId: string, viewerId?: string | null): Promise<void> {
  if (!storyId || !viewerId) return;
  try {
    await supabase
      .from('story_views')
      .upsert(
        { story_id: storyId, viewer_id: viewerId },
        { onConflict: 'story_id,viewer_id', ignoreDuplicates: true }
      );
  } catch {
    // Non-blocking analytics write
  }
}

/**
 * Fetches the list of real Nia users who viewed a specific story (newest first).
 */
export async function fetchStoryViewers(storyId: string): Promise<StoryViewerProfile[]> {
  if (!storyId) return [];
  try {
    const { data, error } = await supabase
      .from('story_views')
      .select(
        'viewer_id, viewed_at, sellers:viewer_id (id, full_name, avatar_url, is_verified, location, bio, category, phone, whatsapp_phone, rating_score, followers_count, following_count)'
      )
      .eq('story_id', storyId)
      .order('viewed_at', { ascending: false })
      .limit(100);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data.map((row: any) => {
      const s = row.sellers || {};
      return {
        viewerId: String(row.viewer_id || s.id || ''),
        fullName: s.full_name || 'Nia Member',
        avatarUrl: s.avatar_url || null,
        isVerified: Boolean(s.is_verified),
        location: s.location || null,
        viewedAt: row.viewed_at || new Date().toISOString(),
        seller: s?.id ? s : undefined,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Deletes an author's own story from public.stories.
 */
export async function deleteStoryById(storyId: string, sellerId: string): Promise<boolean> {
  if (!storyId || !sellerId) return false;
  try {
    const { error } = await supabase
      .from('stories')
      .delete()
      .eq('id', storyId)
      .eq('seller_id', sellerId);
    return !error;
  } catch {
    return false;
  }
}
