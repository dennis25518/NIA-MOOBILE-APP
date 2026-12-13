#!/usr/bin/env node
/**
 * One-shot backfill script for existing NIA listings without media_aspect_ratio.
 *
 * Prerequisites:
 *   1. Run supabase/sql/listing_media_aspect_ratio.sql in Supabase SQL Editor.
 *   2. Run: node scripts/backfill-media-ratios.mjs [--dry-run]
 *
 * Reads .env in repo root (EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY,
 * and optional SUPABASE_SERVICE_ROLE_KEY for direct PATCH updates).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const DRY_RUN = process.argv.includes('--dry-run');

const MEDIA_MIN_RATIO = 0.75;
const MEDIA_MAX_PHOTO_RATIO = 1.25;
const MEDIA_MAX_VIDEO_RATIO = 1.38;

function loadEnv(filePath) {
  const env = { ...process.env };
  if (!fs.existsSync(filePath)) return env;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!env[key]) env[key] = val;
  }
  return env;
}

function clampRatio(width, height, isVideo) {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const raw = height / width;
  const maxRatio = isVideo ? MEDIA_MAX_VIDEO_RATIO : MEDIA_MAX_PHOTO_RATIO;
  return Number(Math.max(MEDIA_MIN_RATIO, Math.min(maxRatio, raw)).toFixed(3));
}

function parseExifOrientation(buf, tiffStart) {
  if (tiffStart + 8 > buf.length) return 1;
  const endian = buf.toString('ascii', tiffStart, tiffStart + 2);
  const le = endian === 'II';
  const read16 = (off) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const read32 = (off) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  if (read16(tiffStart + 2) !== 0x002a) return 1;
  const ifdOffset = tiffStart + read32(tiffStart + 4);
  if (ifdOffset + 2 > buf.length) return 1;
  const entries = read16(ifdOffset);
  for (let i = 0; i < entries; i++) {
    const entryOff = ifdOffset + 2 + i * 12;
    if (entryOff + 12 > buf.length) break;
    const tag = read16(entryOff);
    if (tag === 0x0112) {
      return read16(entryOff + 8);
    }
  }
  return 1;
}

function parseImageDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;

  // 1. PNG
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  // 2. GIF
  if (buf.toString('ascii', 0, 3) === 'GIF') {
    return {
      width: buf.readUInt16LE(6),
      height: buf.readUInt16LE(8),
    };
  }

  // 3. WebP (RIFF....WEBP)
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width, height };
    }
    if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
    if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }
  }

  // 4. JPEG (with EXIF Orientation support)
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    let orientation = 1;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xff) offset++;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset++;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;

      if (marker === 0xe1 && segLen >= 14 && buf.toString('ascii', offset + 2, offset + 8) === 'Exif\0\0') {
        orientation = parseExifOrientation(buf, offset + 8);
      }

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (orientation >= 5 && orientation <= 8) {
          return { width: height, height: width };
        }
        return { width, height };
      }

      offset += segLen;
    }
  }

  return null;
}

async function fetchImageDimensions(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    // Range request first (header fits cleanly inside 64 KB)
    let res = await fetch(url, {
      headers: { Range: 'bytes=0-65535' },
      signal: controller.signal,
    });
    if (!res.ok) {
      res = await fetch(url, { signal: controller.signal });
    }
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    let dims = parseImageDimensions(Buffer.from(arrayBuf));
    if (!dims && res.status === 206) {
      const fullRes = await fetch(url, { signal: controller.signal });
      if (fullRes.ok) {
        dims = parseImageDimensions(Buffer.from(await fullRes.arrayBuffer()));
      }
    }
    return dims;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const env = loadEnv(ENV_PATH);
  const supabaseUrl = (env.EXPO_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const apiKey = env.SUPABASE_SERVICE_ROLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  const hasServiceRole = Boolean(env.SUPABASE_SERVICE_ROLE_KEY);

  if (!supabaseUrl || !apiKey) {
    console.error('Missing EXPO_PUBLIC_SUPABASE_URL or API key in .env');
    process.exit(1);
  }

  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  console.log(`Starting listing media aspect ratio backfill${DRY_RUN ? ' (DRY RUN)' : ''}...`);

  const PAGE_SIZE = 100;
  let offset = 0;
  let totalScanned = 0;
  let alreadySet = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let rpcMissingWarned = false;

  while (true) {
    const queryUrl = `${supabaseUrl}/rest/v1/listings?select=id,media_type,video_url,thumbnail_url,image_url,images,attributes,media_aspect_ratio&order=created_at.desc&limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await fetch(queryUrl, { headers });

    // Graceful fallback if user hasn't added media_aspect_ratio column yet
    let rows;
    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('media_aspect_ratio') && errText.includes('does not exist')) {
        console.error('\nColumn media_aspect_ratio not found yet.');
        console.error('Please run supabase/sql/listing_media_aspect_ratio.sql in your Supabase SQL Editor first.');
        process.exit(1);
      }
      throw new Error(`Failed to fetch listings (${res.status}): ${errText}`);
    } else {
      rows = await res.json();
    }

    if (!Array.isArray(rows) || rows.length === 0) break;

    for (const row of rows) {
      totalScanned++;
      const existing = row.media_aspect_ratio ?? row.attributes?.media_aspect_ratio;
      if (existing != null && Number.isFinite(Number(existing))) {
        alreadySet++;
        continue;
      }

      const isVideo = Boolean(row.media_type === 'video' && row.video_url);
      const firstImage =
        Array.isArray(row.images) && row.images.length > 0 ? row.images[0] : row.image_url;
      const coverUrl = row.thumbnail_url || firstImage;

      if (!coverUrl || typeof coverUrl !== 'string' || !/^https?:\/\//i.test(coverUrl)) {
        skippedCount++;
        continue;
      }

      const dims = await fetchImageDimensions(coverUrl);
      const ratio = dims ? clampRatio(dims.width, dims.height, isVideo) : null;
      if (ratio == null) {
        console.log(`  [skip] ${row.id} (could not read dimensions from ${coverUrl})`);
        skippedCount++;
        continue;
      }

      if (DRY_RUN) {
        console.log(`  [dry-run] ${row.id} -> ${dims.width}x${dims.height} => ratio=${ratio}`);
        updatedCount++;
        continue;
      }

      if (hasServiceRole) {
        const nextAttrs = {
          ...(row.attributes && typeof row.attributes === 'object' ? row.attributes : {}),
          media_aspect_ratio: ratio,
        };
        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/listings?id=eq.${encodeURIComponent(row.id)}`,
          {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=minimal' },
            body: JSON.stringify({
              media_aspect_ratio: ratio,
              attributes: nextAttrs,
            }),
          }
        );
        if (!patchRes.ok) {
          console.warn(`  [warn] ${row.id} PATCH failed: ${await patchRes.text()}`);
          skippedCount++;
          continue;
        }
      } else {
        const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/backfill_listing_media_ratio`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_listing_id: String(row.id),
            p_ratio: ratio,
          }),
        });
        if (!rpcRes.ok) {
          const msg = await rpcRes.text();
          if (!rpcMissingWarned && msg.includes('backfill_listing_media_ratio')) {
            rpcMissingWarned = true;
            console.error('\nRPC backfill_listing_media_ratio not found.');
            console.error('Please run supabase/sql/listing_media_aspect_ratio.sql in your Supabase SQL Editor first.');
            process.exit(1);
          }
          console.warn(`  [warn] ${row.id} RPC failed: ${msg}`);
          skippedCount++;
          continue;
        }
      }

      updatedCount++;
      console.log(`  [ok] ${row.id} -> ${dims.width}x${dims.height} (ratio=${ratio})`);
    }

    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  console.log('\nBackfill Summary:');
  console.log(`  Scanned:     ${totalScanned}`);
  console.log(`  Already set: ${alreadySet}`);
  console.log(`  Updated:     ${updatedCount}${DRY_RUN ? ' (dry-run)' : ''}`);
  console.log(`  Skipped:     ${skippedCount}`);
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
