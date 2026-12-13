import { supabase } from '../core/supabase';
import { compressImage, uriToUint8Array } from '../media/imageCompression';
import { uploadMediaToR2 } from './r2UploadService';

export const BUCKET_NAME = 'NIA-ASSETS';

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function extractStorageErrorMessage(
  error: any,
  fallback: string = 'Storage upload failed.'
): Promise<string> {
  try {
    const orig = error?.originalError;
    if (orig && typeof orig.text === 'function') {
      const rawText = await (orig.clone ? orig.clone().text() : orig.text());
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText);
          const msg = parsed?.message || parsed?.error_description || parsed?.error;
          if (msg) return `${msg} (HTTP ${orig.status || error?.status || '?'})`;
        } catch {
          return `${rawText.slice(0, 140)} (HTTP ${orig.status || error?.status || '?'})`;
        }
      }
    }
  } catch {}
  if (error?.message && !String(error.message).startsWith('{')) {
    return String(error.message);
  }
  const status = error?.status || error?.statusCode || error?.originalError?.status;
  return status ? `${fallback} (HTTP ${status})` : fallback;
}

/**
 * Uploads a local listing photo (from ImagePicker or camera) to Cloudflare R2 (listings/),
 * with automatic fallback to Supabase Storage bucket NIA-ASSETS.
 * Preserves compressed width & height for Option D Smart Auto-Height.
 */
export async function uploadListingPhoto(
  uri: string,
  sellerId: string
): Promise<{ url: string; width?: number; height?: number; error?: string }> {
  try {
    // 1. Compress raw image (1280px max, 0.82 quality; WebP on Android / JPEG on iOS)
    const compressed = await compressImage(uri, {
      maxDimension: 1280,
      quality: 0.82,
      format: 'webp',
    });

    // Primary: Upload public listing photos to Cloudflare R2 (10 GB free, zero egress)
    try {
      const r2Url = await uploadMediaToR2({
        localUri: compressed.uri,
        folder: 'listings',
        contentType: compressed.mimeType,
        fileExt: compressed.extension,
        maxSizeBytes: 15 * 1024 * 1024,
      });
      return {
        url: r2Url,
        width: compressed.width,
        height: compressed.height,
      };
    } catch (r2Err: any) {
      console.warn(
        '[storage] R2 listing photo upload failed, falling back to Supabase:',
        r2Err?.message || r2Err
      );
    }

    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${compressed.extension}`;
    const path = `listing_images/${sellerId || 'seller'}/${filename}`;

    // 2. Fallback: Upload to Supabase Storage NIA-ASSETS
    const bytes = await uriToUint8Array(compressed.uri, compressed.base64);

    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, toArrayBuffer(bytes), {
        contentType: compressed.mimeType,
        cacheControl: '31536000', // 1 year immutable cache
        upsert: true,
      });

    if (error) {
      const msg = await extractStorageErrorMessage(error, 'Listing photo upload failed');
      console.warn('[storage] Upload error, falling back:', msg);
      return { url: uri, error: msg };
    }

    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(path);

    return {
      url: publicUrlData.publicUrl,
      width: compressed.width,
      height: compressed.height,
    };
  } catch (err: any) {
    console.warn('[storage] Exception during upload:', err?.message || err);
    return { url: uri, error: err?.message };
  }
}

/**
 * Uploads an avatar image to Cloudflare R2 (avatars/),
 * with automatic fallback to Supabase Storage bucket NIA-ASSETS.
 */
export async function uploadSellerAvatar(
  uri: string,
  sellerId: string
): Promise<{ url: string; error?: string }> {
  try {
    const compressed = await compressImage(uri, {
      maxDimension: 600,
      quality: 0.85,
      format: 'webp',
    });

    // Primary: Upload public seller avatars to Cloudflare R2
    try {
      const r2Url = await uploadMediaToR2({
        localUri: compressed.uri,
        folder: 'avatars',
        contentType: compressed.mimeType,
        fileExt: compressed.extension,
        maxSizeBytes: 8 * 1024 * 1024,
      });
      return { url: r2Url };
    } catch (r2Err: any) {
      console.warn(
        '[storage] R2 avatar upload failed, falling back to Supabase:',
        r2Err?.message || r2Err
      );
    }

    const filename = `avatar-${Date.now()}.${compressed.extension}`;
    const path = `seller_profiles/${sellerId || 'seller'}/${filename}`;

    const bytes = await uriToUint8Array(compressed.uri, compressed.base64);

    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, toArrayBuffer(bytes), {
        contentType: compressed.mimeType,
        cacheControl: '31536000',
        upsert: true,
      });

    if (error) {
      const msg = await extractStorageErrorMessage(error, 'Avatar upload failed');
      return { url: uri, error: msg };
    }

    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(path);

    return { url: publicUrlData.publicUrl };
  } catch (err: any) {
    return { url: uri, error: err?.message };
  }
}

/**
 * Uploads verification document or selfie to Supabase Storage bucket NIA-ASSETS
 */
export async function uploadVerificationDoc(
  uri: string,
  sellerId: string,
  docType: string = 'document'
): Promise<{ url: string; error?: string }> {
  try {
    const compressed = await compressImage(uri, {
      maxDimension: 1400,
      quality: 0.85,
      format: 'webp',
    });

    const filename = `verif-${docType}-${Date.now()}.${compressed.extension}`;
    const path = `verification_docs/${sellerId || 'seller'}/${filename}`;

    const bytes = await uriToUint8Array(compressed.uri, compressed.base64);

    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, toArrayBuffer(bytes), {
        contentType: compressed.mimeType,
        cacheControl: '31536000',
        upsert: true,
      });

    if (error) {
      const msg = await extractStorageErrorMessage(error, 'Verification doc upload failed');
      return { url: uri, error: msg };
    }

    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(path);

    return { url: publicUrlData.publicUrl };
  } catch (err: any) {
    return { url: uri, error: err?.message };
  }
}
