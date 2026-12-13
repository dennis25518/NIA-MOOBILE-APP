import {
  isNativeVideoTrimmerAvailable,
  trimVideoNative,
} from '../../modules/nia-video-trimmer';

export function isNativeTrimmerAvailable(): boolean {
  return isNativeVideoTrimmerAvailable();
}

/**
 * Cuts a video segment natively on Android (Media3 Transformer) or iOS (AVAssetExportSession).
 * Returns `{ uri: sourceUri, trimmed: false }` safely when running in Expo Go without the native module.
 */
export async function trimVideoSegment(
  sourceUri: string,
  startMs: number,
  endMs: number
): Promise<{ uri: string; trimmed: boolean }> {
  if (!sourceUri || endMs <= startMs) {
    return { uri: sourceUri, trimmed: false };
  }
  return trimVideoNative(sourceUri, Math.max(0, Math.round(startMs)), Math.round(endMs));
}
