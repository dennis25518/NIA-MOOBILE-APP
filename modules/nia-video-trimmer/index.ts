import { requireOptionalNativeModule } from 'expo';

interface NiaVideoTrimmerNativeModule {
  trimVideo(sourceUri: string, startMs: number, endMs: number): Promise<string>;
}

const nativeTrimmer = requireOptionalNativeModule<NiaVideoTrimmerNativeModule>('NiaVideoTrimmer');

export function isNativeVideoTrimmerAvailable(): boolean {
  return Boolean(nativeTrimmer && typeof nativeTrimmer.trimVideo === 'function');
}

export async function trimVideoNative(
  sourceUri: string,
  startMs: number,
  endMs: number
): Promise<{ uri: string; trimmed: boolean }> {
  if (!nativeTrimmer || typeof nativeTrimmer.trimVideo !== 'function') {
    return { uri: sourceUri, trimmed: false };
  }
  const outputUri = await nativeTrimmer.trimVideo(
    sourceUri,
    Math.max(0, Math.round(startMs)),
    Math.round(endMs)
  );
  return { uri: outputUri || sourceUri, trimmed: Boolean(outputUri) };
}
