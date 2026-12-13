import { supabase } from '../core/supabase';

export type R2MediaFolder = 'stories' | 'videos' | 'thumbnails' | 'listings' | 'avatars';

export function inferVideoMimeType(uri: string): { contentType: string; fileExt: string } {
  const clean = String(uri || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.mov')) {
    return { contentType: 'video/quicktime', fileExt: 'mov' };
  }
  if (clean.endsWith('.webm')) {
    return { contentType: 'video/webm', fileExt: 'webm' };
  }
  return { contentType: 'video/mp4', fileExt: 'mp4' };
}

async function extractFunctionError(error: any, fallback: string): Promise<string> {
  try {
    const res = error?.context;
    if (res) {
      const text = await (res.clone ? res.clone().text() : res.text?.());
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed?.error) return String(parsed.error);
          if (parsed?.message) return String(parsed.message);
        } catch {
          return `${fallback} (HTTP ${res.status || '?'}: ${text.slice(0, 120)})`;
        }
      }
    }
  } catch {
    // ignore parse error
  }
  return error?.message || fallback;
}

function uploadBlobWithProgress(
  uploadUrl: string,
  blob: Blob,
  contentType: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Cloud storage upload failed (HTTP ${xhr.status}). Please try again.`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media to cloud storage.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Upload timed out. Please check your connection and try again.'));
    };

    xhr.send(blob);
  });
}

/**
 * Uploads a local video or image file directly to Cloudflare R2 (nia-videos bucket)
 * using a short-lived presigned PUT URL from the r2-presign-upload Supabase Edge Function.
 */
export async function uploadMediaToR2(params: {
  localUri: string;
  folder: R2MediaFolder;
  contentType: string;
  fileExt?: string;
  maxSizeBytes?: number;
  onProgress?: (percent: number) => void;
}): Promise<string> {
  const {
    localUri,
    folder,
    contentType,
    fileExt,
    maxSizeBytes = 35 * 1024 * 1024,
    onProgress,
  } = params;

  const localRes = await fetch(localUri);
  const blob = await localRes.blob();

  if (!blob || blob.size <= 0) {
    throw new Error('Could not read the selected media file.');
  }

  if (blob.size > maxSizeBytes) {
    const maxMb = Math.round(maxSizeBytes / (1024 * 1024));
    throw new Error(
      `File is too large (${(blob.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed is ${maxMb} MB.`
    );
  }

  const { data, error } = await supabase.functions.invoke('r2-presign-upload', {
    body: {
      folder,
      contentType,
      fileExt,
    },
  });

  if (error) {
    const msg = await extractFunctionError(error, 'Could not authorize media upload.');
    throw new Error(msg);
  }

  if (!data?.ok || !data?.uploadUrl || !data?.publicUrl) {
    throw new Error(data?.error || 'Upload authorization failed.');
  }

  if (onProgress) {
    await uploadBlobWithProgress(data.uploadUrl, blob, contentType, onProgress);
  } else {
    const putRes = await fetch(data.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
      body: blob,
    });

    if (!putRes.ok) {
      throw new Error(`Cloud storage upload failed (HTTP ${putRes.status}). Please try again.`);
    }
  }

  return String(data.publicUrl);
}
