import { TurboModuleRegistry } from 'react-native';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { compressImage } from './imageCompression';

/**
 * Compresses a local video file to 720p H.264 MP4 before upload using hardware encoding.
 * Lazily loads react-native-compressor so Expo Go never crashes if the native module isn't bundled.
 */
export async function compressVideoForUpload(
  localUri: string,
  options?: {
    maxSize?: number;
    onProgress?: (progress: number) => void;
  }
): Promise<string> {
  if (!localUri || /^https?:\/\//i.test(localUri)) {
    return localUri;
  }

  if (!TurboModuleRegistry.get('NitroModules')) {
    return localUri;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const compressor = require('react-native-compressor');
    const VideoCompressor = compressor?.Video || compressor?.default?.Video;
    if (!VideoCompressor || typeof VideoCompressor.compress !== 'function') {
      return localUri;
    }

    const compressedUri: string = await VideoCompressor.compress(
      localUri,
      {
        compressionMethod: 'auto',
        maxSize: options?.maxSize ?? 720,
      },
      (progress: number) => {
        if (typeof progress === 'number' && !Number.isNaN(progress)) {
          options?.onProgress?.(Math.min(1, Math.max(0, progress)));
        }
      }
    );

    return compressedUri || localUri;
  } catch (err) {
    console.warn('[videoCompression] Falling back to original video URI:', err);
    return localUri;
  }
}

/**
 * Extracts a cover frame (at 500ms) from a local video and compresses it to a lightweight WebP/JPEG.
 * Returns the compressed local thumbnail URI or null on failure.
 */
export async function generateVideoThumbnail(localUri: string): Promise<string | null> {
  if (!localUri || /^https?:\/\//i.test(localUri)) {
    return null;
  }

  try {
    const thumb = await VideoThumbnails.getThumbnailAsync(localUri, {
      time: 500,
      quality: 0.78,
    });
    if (!thumb?.uri) return null;

    const compressed = await compressImage(thumb.uri, {
      maxDimension: 960,
      quality: 0.78,
      format: 'webp',
    });

    return compressed.uri || thumb.uri;
  } catch (err) {
    console.warn('[videoCompression] Thumbnail extraction note:', err);
    return null;
  }
}
