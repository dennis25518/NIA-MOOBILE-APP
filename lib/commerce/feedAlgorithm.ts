/**
 * Smart Discovery Feed Algorithm for NIA Social Commerce Marketplace
 * 
 * Solves the early-stage marketplace "cold-start" problem:
 * 1. Deterministic Seeded Shuffle: Different users (or different sessions) see unique,
 *    exciting arrangements rather than identical chronological lists, without UI jumping or duplicates.
 * 2. Category Interleaving (Anti-Clustering): Prevents consecutive items from the same
 *    category or seller (e.g. 5 phones in a row).
 * 3. Guaranteed Boost Slotting: Injects paid/boosted listings at regular, prominent intervals (e.g. slots 0, 4, 8...).
 * 4. Pull-to-Refresh Re-roll: Incrementing the refreshSeed re-shuffles the feed dynamically.
 */

/**
 * 32-bit FNV-1a hash function for strings
 */
export function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Mulberry32 pseudo-random number generator for deterministic seeds
 */
function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fisher-Yates shuffle using deterministic pseudo-random generator
 */
export function seededShuffle<T>(array: T[], seed: number): T[] {
  const result = [...array];
  const rng = createSeededRandom(seed);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Category Interleaving: Groups items by category and round-robins them
 * to ensure maximum variety and prevent clustering of identical product types.
 */
export function interleaveCategories<T extends { category?: string; [key: string]: any }>(
  items: T[]
): T[] {
  if (items.length <= 2) return items;

  // Group items by category
  const buckets: Record<string, T[]> = {};
  for (const item of items) {
    const cat = item.category || 'Other';
    if (!buckets[cat]) {
      buckets[cat] = [];
    }
    buckets[cat].push(item);
  }

  // Sort bucket keys by count descending for balanced round-robin
  const sortedCategories = Object.keys(buckets).sort(
    (a, b) => buckets[b].length - buckets[a].length
  );

  const result: T[] = [];
  let hasMore = true;
  let pointer = 0;

  while (hasMore) {
    hasMore = false;
    for (const cat of sortedCategories) {
      const bucket = buckets[cat];
      if (pointer < bucket.length) {
        result.push(bucket[pointer]);
        if (pointer + 1 < bucket.length) {
          hasMore = true;
        }
      }
    }
    pointer++;
  }

  return result;
}

/**
 * Primary Feed Builder
 * Combines Seeded Shuffle + Category Interleaving + Boosted Slot Injection
 */
export function buildDynamicFeed<T extends { id: string; category?: string; is_boosted?: boolean; [key: string]: any }>(
  listings: T[],
  options: {
    userId?: string;
    refreshSeed?: number;
    isBoostActive?: (item: T) => boolean;
    boostInterval?: number; // default: every 4th position
  } = {}
): T[] {
  if (!listings || listings.length === 0) return [];

  const {
    userId = 'guest',
    refreshSeed = 0,
    isBoostActive = (item) => Boolean(item.is_boosted),
    boostInterval = 4,
  } = options;

  // 1. Separate Boosted and Organic listings
  const boostedItems: T[] = [];
  const organicItems: T[] = [];

  for (const item of listings) {
    if (isBoostActive(item)) {
      boostedItems.push(item);
    } else {
      organicItems.push(item);
    }
  }

  // 2. Generate a deterministic seed from userId + refreshSeed
  const baseSeed = hashString(`${userId}_nia_feed_${refreshSeed}`);

  // 3. Shuffle organic listings deterministically
  const shuffledOrganic = seededShuffle(organicItems, baseSeed);

  // 4. Interleave categories to avoid back-to-back same categories
  const interleavedOrganic = interleaveCategories(shuffledOrganic);

  // 5. Shuffle boosted items so multiple boosted items rotate fairly
  const shuffledBoosted = seededShuffle(boostedItems, baseSeed + 101);

  // 6. Inject boosted listings at fixed intervals (slot 0, slot 4, slot 8...)
  const finalFeed: T[] = [];
  let organicIdx = 0;
  let boostedIdx = 0;
  let currentPos = 0;

  while (organicIdx < interleavedOrganic.length || boostedIdx < shuffledBoosted.length) {
    // Check if this slot should receive a boosted item
    const shouldInsertBoost =
      boostedIdx < shuffledBoosted.length &&
      (currentPos === 0 || currentPos % boostInterval === 0 || organicIdx >= interleavedOrganic.length);

    if (shouldInsertBoost) {
      finalFeed.push(shuffledBoosted[boostedIdx++]);
    } else if (organicIdx < interleavedOrganic.length) {
      finalFeed.push(interleavedOrganic[organicIdx++]);
    }
    currentPos++;
  }

  return finalFeed;
}

/**
 * Seller + Category Anti-Clustering:
 * Reorders an already-shuffled list so listings from the same seller do not sit
 * back-to-back or side-by-side in a 2-column grid whenever other sellers exist.
 */
export function diversifyBySellerAndCategory<
  T extends { seller_id?: string; sellers?: { id?: string }; category?: string; [key: string]: any }
>(items: T[]): T[] {
  if (!items || items.length <= 2) return items ? [...items] : [];

  const remaining = [...items];
  const output: T[] = [];

  const getSellerKey = (item: T) =>
    String(item?.seller_id || item?.sellers?.id || '').trim();
  const getCategoryKey = (item: T) =>
    String(item?.category || 'other').trim().toLowerCase();

  while (remaining.length > 0) {
    const last = output.length >= 1 ? output[output.length - 1] : null;
    const prev = output.length >= 2 ? output[output.length - 2] : null;
    const lastSeller = last ? getSellerKey(last) : '';
    const prevSeller = prev ? getSellerKey(prev) : '';
    const lastCat = last ? getCategoryKey(last) : '';

    let pickIdx = remaining.findIndex((cand) => {
      const s = getSellerKey(cand);
      const c = getCategoryKey(cand);
      const diffSeller2 = !s || (s !== lastSeller && s !== prevSeller);
      const diffCat = !c || c !== lastCat;
      return diffSeller2 && diffCat;
    });

    if (pickIdx === -1) {
      pickIdx = remaining.findIndex((cand) => {
        const s = getSellerKey(cand);
        return !s || (s !== lastSeller && s !== prevSeller);
      });
    }

    if (pickIdx === -1) {
      pickIdx = remaining.findIndex((cand) => {
        const s = getSellerKey(cand);
        return !s || s !== lastSeller;
      });
    }

    if (pickIdx === -1) {
      pickIdx = 0;
    }

    output.push(remaining.splice(pickIdx, 1)[0]);
  }

  return output;
}

/**
 * Explore Feed Builder for Search / Discover Products:
 * Shuffles active items per visit/pull-to-refresh, breaks up clusters from any
 * single seller or category, and spreads boosted listings cleanly across slots.
 */
export function buildExploreFeed<
  T extends { id: string; seller_id?: string; sellers?: { id?: string }; category?: string; is_boosted?: boolean; [key: string]: any }
>(
  listings: T[],
  options: {
    userId?: string;
    refreshSeed?: number;
    isBoostActive?: (item: T) => boolean;
    boostInterval?: number;
  } = {}
): T[] {
  if (!listings || listings.length === 0) return [];

  const {
    userId = 'guest',
    refreshSeed = 0,
    isBoostActive = (item) => Boolean(item.is_boosted),
    boostInterval = 5,
  } = options;

  const boostedItems: T[] = [];
  const organicItems: T[] = [];

  for (const item of listings) {
    if (isBoostActive(item)) {
      boostedItems.push(item);
    } else {
      organicItems.push(item);
    }
  }

  const baseSeed = hashString(`${userId}_nia_explore_${refreshSeed}`);
  const shuffledOrganic = seededShuffle(organicItems, baseSeed);
  const diversifiedOrganic = diversifyBySellerAndCategory(shuffledOrganic);
  const shuffledBoosted = diversifyBySellerAndCategory(
    seededShuffle(boostedItems, baseSeed + 211)
  );

  const finalFeed: T[] = [];
  let organicIdx = 0;
  let boostedIdx = 0;
  let currentPos = 0;

  while (organicIdx < diversifiedOrganic.length || boostedIdx < shuffledBoosted.length) {
    const prevSeller =
      finalFeed.length > 0
        ? String(
            finalFeed[finalFeed.length - 1]?.seller_id ||
              finalFeed[finalFeed.length - 1]?.sellers?.id ||
              ''
          )
        : '';

    const nextBoost = boostedIdx < shuffledBoosted.length ? shuffledBoosted[boostedIdx] : null;
    const nextBoostSeller = nextBoost
      ? String(nextBoost.seller_id || nextBoost.sellers?.id || '')
      : '';

    const canPlaceBoost =
      Boolean(nextBoost) &&
      (currentPos === 0 || currentPos % boostInterval === 0 || organicIdx >= diversifiedOrganic.length) &&
      (!prevSeller || !nextBoostSeller || nextBoostSeller !== prevSeller || organicIdx >= diversifiedOrganic.length);

    if (canPlaceBoost && nextBoost) {
      finalFeed.push(shuffledBoosted[boostedIdx++]);
    } else if (organicIdx < diversifiedOrganic.length) {
      finalFeed.push(diversifiedOrganic[organicIdx++]);
    } else if (boostedIdx < shuffledBoosted.length) {
      finalFeed.push(shuffledBoosted[boostedIdx++]);
    }
    currentPos++;
  }

  return finalFeed;
}
