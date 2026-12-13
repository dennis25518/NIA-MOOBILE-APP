import * as ImageManipulator from 'expo-image-manipulator';
import { Image as RNImage, Platform } from 'react-native';

/**
 * Mobile Image Compression for NIA Marketplace
 * - Scales down large camera photos to max 1280px (listings/stories) or 600px (avatars)
 * - Converts to WebP format at 0.82 quality
 * - Returns base64 alongside URI so uploads decode cleanly without Hermes Blob/Response issues
 */

export interface ImageCompressionOptions {
  maxDimension?: number;
  quality?: number;
  format?: 'webp' | 'jpeg';
}

export interface CompressedImageResult {
  uri: string;
  width: number;
  height: number;
  format: 'webp' | 'jpeg';
  mimeType: string;
  extension: string;
  base64?: string;
}

const BASE64_LOOKUP = (() => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const table = new Uint8Array(256);
  table.fill(255);
  for (let i = 0; i < chars.length; i++) {
    table[chars.charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Pure JS base64-to-Uint8Array decoder (safe on Hermes/Android/iOS with zero atob/Blob dependencies).
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n\s]/g, '');
  let len = clean.length;
  if (len === 0) return new Uint8Array(0);

  let padding = 0;
  if (clean[len - 1] === '=') padding++;
  if (len > 1 && clean[len - 2] === '=') padding++;

  const outLen = Math.floor((len * 3) / 4) - padding;
  const out = new Uint8Array(outLen);

  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i)];
    const c2 = BASE64_LOOKUP[clean.charCodeAt(i + 1)];
    const c3 = clean[i + 2] === '=' ? 0 : BASE64_LOOKUP[clean.charCodeAt(i + 2)];
    const c4 = clean[i + 3] === '=' ? 0 : BASE64_LOOKUP[clean.charCodeAt(i + 3)];

    const triplet = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outLen) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triplet & 0xff;
  }

  return out;
}

/**
 * Converts a compressed image (preferring base64) or local URI into a Uint8Array for Supabase Storage upload.
 */
export async function uriToUint8Array(uri: string, base64?: string): Promise<Uint8Array> {
  if (base64 && base64.length > 0) {
    return base64ToUint8Array(base64);
  }
  const response = await fetch(uri);
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function compressImage(
  localUri: string,
  options: ImageCompressionOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension || 1280;
  const quality = options.quality ?? 0.82;
  const requestedFormat = options.format || 'webp';
  const targetFormat: 'webp' | 'jpeg' =
    Platform.OS === 'ios' && requestedFormat === 'webp' ? 'jpeg' : requestedFormat;
  const saveFormat =
    targetFormat === 'webp'
      ? ImageManipulator.SaveFormat.WEBP
      : ImageManipulator.SaveFormat.JPEG;

  try {
    const dimensions = await new Promise<{ width: number; height: number }>((resolve) => {
      RNImage.getSize(
        localUri,
        (w, h) => resolve({ width: w, height: h }),
        () => resolve({ width: 0, height: 0 })
      );
    });

    const actions: ImageManipulator.Action[] = [];

    if (dimensions.width > 0 && dimensions.height > 0) {
      let { width, height } = dimensions;
      if (width > height) {
        if (width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
          actions.push({ resize: { width, height } });
        }
      } else {
        if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
          actions.push({ resize: { width, height } });
        }
      }
    } else {
      actions.push({ resize: { width: maxDimension } });
    }

    const result = await ImageManipulator.manipulateAsync(localUri, actions, {
      compress: quality,
      format: saveFormat,
      base64: true,
    });

    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      format: targetFormat,
      mimeType: targetFormat === 'webp' ? 'image/webp' : 'image/jpeg',
      extension: targetFormat === 'webp' ? 'webp' : 'jpg',
      base64: result.base64,
    };
  } catch (error) {
    console.warn('[ImageCompression] Compression failed, falling back to original URI:', error);
    return {
      uri: localUri,
      width: 0,
      height: 0,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      extension: 'jpg',
    };
  }
}
