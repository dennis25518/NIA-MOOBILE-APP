/**
 * Production-Grade Global & Regional Music Service
 * Powered by Curated Regional/Global Catalog & iTunes Public Discovery API
 * Supports 5 Rich Tabs:
 * 1. For You (Global Shuffle: Chris Brown, Nicki Minaj, Bruno Mars, Migos, Drake, etc.)
 * 2. Trending (Viral global reels & chart hits)
 * 3. AfroBeats (Top African hits: Burna Boy, Wizkid, Rema, Asake, Davido, etc.)
 * 4. Amapiano (South African / continental piano bangers: Kabza De Small, Tyler ICU, TitoM, etc.)
 * 5. BongoFleva (Strictly Tanzanian anthems: Diamond Platnumz, Ali Kiba, Marioo, Zuchu, etc.)
 */

import {
  CATALOG_FOR_YOU,
  CATALOG_TRENDING,
  CATALOG_AFROBEATS,
  CATALOG_AMAPIANO,
  CATALOG_BONGOFLEVA,
  ALL_LOCAL_TRACKS,
} from '../media/musicCatalog';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  previewUrl: string;
  artwork: string;
  durationMillis?: number;
  collectionName?: string;
  genre?: string;
  startTimeSec?: number;
  clipDurationSec?: number;
}

// In-memory cache to prevent repeated network requests for popular queries
const searchCache = new Map<string, MusicTrack[]>();

// 5 Universal Discovery Tabs
export const MUSIC_GLOBAL_TABS = [
  { id: 'for_you', label: 'For You' },
  { id: 'trending', label: 'Trending' },
  { id: 'afrobeats', label: 'AfroBeats' },
  { id: 'amapiano', label: 'Amapiano' },
  { id: 'bongofleva', label: 'BongoFleva' },
];

/**
 * Seeded pseudo-random shuffle for personalized 'For You' feeds.
 * Different users or different sessions see a fresh, distinct track order.
 */
function seededShuffle<T>(array: T[], seedStr?: string): T[] {
  const arr = array.filter((item): item is T => item != null);
  let seed = 0;
  if (seedStr) {
    for (let i = 0; i < seedStr.length; i++) {
      seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    }
  } else {
    seed = Date.now() >>> 0;
  }
  seed = seed % 233280;

  function random() {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  }

  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Retrieve curated tracks for a given tab with zero latency.
 */
export function getTracksForTab(tabId: string, userSeed?: string): MusicTrack[] {
  switch (tabId) {
    case 'for_you':
      return seededShuffle(CATALOG_FOR_YOU, userSeed);
    case 'trending':
      return CATALOG_TRENDING;
    case 'afrobeats':
      return CATALOG_AFROBEATS;
    case 'amapiano':
      return CATALOG_AMAPIANO;
    case 'bongofleva':
      return CATALOG_BONGOFLEVA;
    default:
      return CATALOG_FOR_YOU;
  }
}

// Default export for immediate rendering
export const CURATED_GLOBAL_TRACKS = CATALOG_FOR_YOU;
export const CURATED_TANZANIAN_TRACKS = CATALOG_BONGOFLEVA;
export const MUSIC_CATEGORIES = MUSIC_GLOBAL_TABS;

/**
 * Universal global music search:
 * 1. Instantly queries 170+ local curated tracks for zero-latency instant match.
 * 2. If online and searching, supplements with live iTunes query.
 */
export async function searchGlobalMusic(
  searchTerm: string,
  limit: number = 30
): Promise<MusicTrack[]> {
  const cleanTerm = searchTerm.trim().toLowerCase();
  if (!cleanTerm) {
    return CATALOG_FOR_YOU;
  }

  // 1. Instant local match across 170+ catalog items
  const localMatches = ALL_LOCAL_TRACKS.filter(
    (t) =>
      t.title.toLowerCase().includes(cleanTerm) ||
      t.artist.toLowerCase().includes(cleanTerm) ||
      (t.genre && t.genre.toLowerCase().includes(cleanTerm))
  );

  // If local match has sufficient results, return immediately
  if (localMatches.length >= 8) {
    return localMatches.slice(0, limit);
  }

  const cacheKey = `${cleanTerm}_${limit}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  try {
    const encodedTerm = encodeURIComponent(cleanTerm);
    const url = `https://itunes.apple.com/search?term=${encodedTerm}&media=music&entity=song&limit=${limit}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!response.ok) {
      return localMatches.length > 0 ? localMatches : CATALOG_FOR_YOU;
    }

    const data = await response.json();
    if (!data.results || !Array.isArray(data.results)) {
      return localMatches.length > 0 ? localMatches : CATALOG_FOR_YOU;
    }

    const remoteTracks: MusicTrack[] = data.results
      .filter((item: any) => Boolean(item.previewUrl && item.trackName))
      .map((item: any) => ({
        id: `itunes_${item.trackId || item.collectionId}`,
        title: item.trackName || 'Unknown Title',
        artist: item.artistName || 'Unknown Artist',
        previewUrl: item.previewUrl,
        artwork: (item.artworkUrl100 || item.artworkUrl60 || '').replace('100x100bb.jpg', '200x200bb.jpg'),
        durationMillis: item.trackTimeMillis || 30000,
        collectionName: item.collectionName,
        genre: item.primaryGenreName,
        startTimeSec: 0,
        clipDurationSec: 15,
      }));

    // Merge local and remote without duplicates
    const seen = new Set(localMatches.map((m) => m.id));
    const merged = [...localMatches];
    for (const rt of remoteTracks) {
      if (!seen.has(rt.id)) {
        seen.add(rt.id);
        merged.push(rt);
      }
    }

    const finalResult = merged.length > 0 ? merged.slice(0, limit) : CATALOG_FOR_YOU;
    searchCache.set(cacheKey, finalResult);
    return finalResult;
  } catch {
    return localMatches.length > 0 ? localMatches : CATALOG_FOR_YOU;
  }
}

// Backward-compatible alias
export const searchTanzanianMusic = searchGlobalMusic;
