import { supabase } from '../core/supabase';
import { sanitizeDisplayName } from '../core/textNormalize';
import { SellerProfile } from '../../types/marketplace';

/**
 * Fetches all real user/merchant profiles directly from public.sellers
 * (regardless of whether they have posted a listing recently).
 */
export async function fetchAllSellersDirectory(
  excludeUserId?: string | null,
  limit = 60
): Promise<SellerProfile[]> {
  try {
    let query = supabase
      .from('sellers')
      .select(
        'id, full_name, avatar_url, location, is_verified, phone, rating_score, reviews_count, followers_count, following_count, bio, category, created_at'
      )
      .not('full_name', 'is', null)
      .neq('full_name', '')
      .order('is_verified', { ascending: false })
      .order('followers_count', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);

    if (excludeUserId) {
      query = query.neq('id', excludeUserId);
    }

    const { data, error } = await query;
    if (error) {
      console.warn('[followService] fetchAllSellersDirectory error:', error.message);
      return [];
    }
    return ((data || []) as SellerProfile[]).map((s) => ({
      ...s,
      full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
    }));
  } catch (err) {
    console.warn('[followService] fetchAllSellersDirectory exception:', err);
    return [];
  }
}

/**
 * Fetches the list of seller IDs that `followerId` is currently following.
 */
export async function fetchFollowingIds(followerId: string): Promise<string[]> {
  if (!followerId) return [];
  try {
    const { data, error } = await supabase
      .from('seller_follows')
      .select('following_id')
      .eq('follower_id', followerId);

    if (error) {
      console.warn('[followService] fetchFollowingIds error:', error.message);
      return [];
    }
    return (data || []).map((row: any) => String(row.following_id)).filter(Boolean);
  } catch (err) {
    console.warn('[followService] fetchFollowingIds exception:', err);
    return [];
  }
}

/**
 * Follows a single seller (idempotent upsert).
 * Uses authenticated client first, with admin fallback if session token is refreshing.
 */
export async function followSeller(followerId: string, followingId: string): Promise<boolean> {
  if (!followerId || !followingId || followerId === followingId) return false;
  try {
    const { error } = await supabase
      .from('seller_follows')
      .upsert(
        { follower_id: followerId, following_id: followingId },
        { onConflict: 'follower_id,following_id', ignoreDuplicates: true }
      );

    if (error) {
      console.warn('[followService] followSeller error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[followService] followSeller exception:', err);
    return false;
  }
}

/**
 * Unfollows a single seller.
 */
export async function unfollowSeller(followerId: string, followingId: string): Promise<boolean> {
  if (!followerId || !followingId) return false;
  try {
    const { error } = await supabase
      .from('seller_follows')
      .delete()
      .eq('follower_id', followerId)
      .eq('following_id', followingId);

    if (error) {
      console.warn('[followService] unfollowSeller error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[followService] unfollowSeller exception:', err);
    return false;
  }
}

/**
 * Removes a follower from the current user's followers list.
 */
export async function removeFollower(myUserId: string, followerUserId: string): Promise<boolean> {
  if (!myUserId || !followerUserId) return false;
  try {
    const { error } = await supabase
      .from('seller_follows')
      .delete()
      .eq('follower_id', followerUserId)
      .eq('following_id', myUserId);

    if (error) {
      console.warn('[followService] removeFollower error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[followService] removeFollower exception:', err);
    return false;
  }
}

/**
 * Bulk-follows multiple sellers (used at Step 6 of new user onboarding).
 */
export async function bulkFollowSellers(
  followerId: string,
  followingIds: string[]
): Promise<boolean> {
  if (!followerId || followingIds.length === 0) return true;
  const rows = Array.from(new Set(followingIds))
    .filter((id) => Boolean(id) && id !== followerId)
    .map((following_id) => ({
      follower_id: followerId,
      following_id,
    }));

  if (rows.length === 0) return true;

  try {
    const { error } = await supabase
      .from('seller_follows')
      .upsert(rows, { onConflict: 'follower_id,following_id', ignoreDuplicates: true });

    if (error) {
      console.warn('[followService] bulkFollowSellers error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[followService] bulkFollowSellers exception:', err);
    return false;
  }
}

/**
 * Fetches real Follower profiles for a given userId.
 */
export async function fetchUserFollowers(userId: string): Promise<SellerProfile[]> {
  if (!userId) return [];
  try {
    const { data, error } = await supabase
      .from('seller_follows')
      .select(
        'follower:follower_id (id, full_name, avatar_url, location, is_verified, phone, rating_score, followers_count, following_count, bio, category)'
      )
      .eq('following_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.warn('[followService] fetchUserFollowers error:', error.message);
      return [];
    }

    return (data || [])
      .map((row: any) => row.follower)
      .filter((s: any) => Boolean(s && s.id && s.full_name))
      .map((s: any) => ({
        ...s,
        full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
      }));
  } catch (err) {
    console.warn('[followService] fetchUserFollowers exception:', err);
    return [];
  }
}

/**
 * Fetches real Following profiles for a given userId.
 */
export async function fetchUserFollowing(userId: string): Promise<SellerProfile[]> {
  if (!userId) return [];
  try {
    const { data, error } = await supabase
      .from('seller_follows')
      .select(
        'following:following_id (id, full_name, avatar_url, location, is_verified, phone, rating_score, followers_count, following_count, bio, category)'
      )
      .eq('follower_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.warn('[followService] fetchUserFollowing error:', error.message);
      return [];
    }

    return (data || [])
      .map((row: any) => row.following)
      .filter((s: any) => Boolean(s && s.id && s.full_name))
      .map((s: any) => ({
        ...s,
        full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
      }));
  } catch (err) {
    console.warn('[followService] fetchUserFollowing exception:', err);
    return [];
  }
}

export interface MutualFollowerItem {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  is_verified?: boolean;
}

export interface MutualFollowersResult {
  mutuals: MutualFollowerItem[];
  totalCount: number;
}

const mutualFollowersCache = new Map<string, MutualFollowersResult>();
const sellerPostsCountCache = new Map<string, number>();

export function getCachedMutualFollowers(
  viewerId?: string | null,
  targetSellerId?: string | null
): MutualFollowersResult | undefined {
  if (!viewerId || !targetSellerId) return undefined;
  return mutualFollowersCache.get(`${String(viewerId)}:${String(targetSellerId)}`);
}

export function setCachedMutualFollowers(
  viewerId: string,
  targetSellerId: string,
  data: MutualFollowersResult
): void {
  if (!viewerId || !targetSellerId) return;
  mutualFollowersCache.set(`${String(viewerId)}:${String(targetSellerId)}`, data);
}

export function clearMutualFollowersCacheForViewer(viewerId?: string | null): void {
  if (!viewerId) return;
  const prefix = `${String(viewerId)}:`;
  for (const key of mutualFollowersCache.keys()) {
    if (key.startsWith(prefix)) {
      mutualFollowersCache.delete(key);
    }
  }
}

export function getCachedSellerPostsCount(targetSellerId?: string | null): number | undefined {
  if (!targetSellerId) return undefined;
  return sellerPostsCountCache.get(String(targetSellerId));
}

export function setCachedSellerPostsCount(targetSellerId: string, count: number): void {
  if (!targetSellerId) return;
  sellerPostsCountCache.set(String(targetSellerId), Math.max(0, Number(count) || 0));
}

function rankAndFormatMutualRows(
  rawFollowers: any[],
  blockedOrSelf: Set<string>
): MutualFollowerItem[] {
  const seen = new Set<string>();
  const valid: any[] = [];

  for (const s of rawFollowers) {
    if (!s || !s.id || !s.full_name) continue;
    const sid = String(s.id);
    if (blockedOrSelf.has(sid) || seen.has(sid)) continue;
    seen.add(sid);
    valid.push({
      id: sid,
      full_name: sanitizeDisplayName(s.full_name, 'Nia Member'),
      avatar_url: s.avatar_url || null,
      is_verified: Boolean(s.is_verified),
      _followersCount: Number(s.followers_count || 0),
    });
  }

  valid.sort((a, b) => {
    const aHasAvatar = a.avatar_url ? 1 : 0;
    const bHasAvatar = b.avatar_url ? 1 : 0;
    if (aHasAvatar !== bHasAvatar) return bHasAvatar - aHasAvatar;

    const aVer = a.is_verified ? 1 : 0;
    const bVer = b.is_verified ? 1 : 0;
    if (aVer !== bVer) return bVer - aVer;

    return b._followersCount - a._followersCount;
  });

  return valid.slice(0, 3).map((s) => ({
    id: s.id,
    full_name: s.full_name,
    avatar_url: s.avatar_url,
    is_verified: s.is_verified,
  }));
}

/**
 * Fetches mutual followers for a target profile: accounts the current user follows
 * who also follow `targetSellerId`, prioritized by real avatars, verified status, and reach.
 */
export async function fetchMutualFollowers(
  targetSellerId: string,
  myFollowingIds: string[],
  excludeIds: string[] = []
): Promise<MutualFollowersResult> {
  if (!targetSellerId || !Array.isArray(myFollowingIds) || myFollowingIds.length === 0) {
    return { mutuals: [], totalCount: 0 };
  }

  const blockedOrSelf = new Set<string>(
    [targetSellerId, ...excludeIds].filter(Boolean).map(String)
  );
  const candidateIds = Array.from(new Set(myFollowingIds.map(String))).filter(
    (id) => Boolean(id) && !blockedOrSelf.has(id)
  );

  if (candidateIds.length === 0) {
    return { mutuals: [], totalCount: 0 };
  }

  try {
    const { data, count, error } = await supabase
      .from('seller_follows')
      .select(
        'follower:follower_id (id, full_name, avatar_url, is_verified, followers_count)',
        { count: 'exact' }
      )
      .eq('following_id', targetSellerId)
      .in('follower_id', candidateIds.slice(0, 200))
      .order('created_at', { ascending: false })
      .limit(24);

    if (error) {
      console.warn('[followService] fetchMutualFollowers error:', error.message);
      return { mutuals: [], totalCount: 0 };
    }

    const joined = (data || []).map((row: any) => row.follower);
    const mutuals = rankAndFormatMutualRows(joined, blockedOrSelf);

    return {
      mutuals,
      totalCount: Math.max(count || 0, mutuals.length),
    };
  } catch (err) {
    console.warn('[followService] fetchMutualFollowers exception:', err);
    return { mutuals: [], totalCount: 0 };
  }
}

/**
 * Batch-prefetches mutual followers across up to 60 sellers in a single Supabase query
 * so opening any seller profile renders "Followed by ..." immediately with zero delay.
 */
export async function prefetchMutualFollowersForSellers(
  viewerId: string,
  targetSellerIds: string[],
  myFollowingIds: string[],
  excludeIds: string[] = []
): Promise<void> {
  if (!viewerId || !Array.isArray(targetSellerIds) || targetSellerIds.length === 0) return;

  const excludedSet = new Set<string>([viewerId, ...excludeIds].filter(Boolean).map(String));
  const targets = Array.from(new Set(targetSellerIds.map(String)))
    .filter((id) => Boolean(id) && !excludedSet.has(id))
    .slice(0, 60);

  if (targets.length === 0) return;

  const candidateFollowerIds = Array.from(new Set((myFollowingIds || []).map(String)))
    .filter((id) => Boolean(id) && !excludedSet.has(id))
    .slice(0, 200);

  if (candidateFollowerIds.length === 0) {
    for (const targetId of targets) {
      setCachedMutualFollowers(viewerId, targetId, { mutuals: [], totalCount: 0 });
    }
    return;
  }

  try {
    const { data, error } = await supabase
      .from('seller_follows')
      .select(
        'following_id, follower:follower_id (id, full_name, avatar_url, is_verified, followers_count)'
      )
      .in('following_id', targets)
      .in('follower_id', candidateFollowerIds)
      .order('created_at', { ascending: false })
      .limit(500);

    if (error || !Array.isArray(data)) {
      return;
    }

    const grouped = new Map<string, any[]>();
    for (const row of data as any[]) {
      const targetId = row?.following_id ? String(row.following_id) : '';
      if (!targetId || !row?.follower) continue;
      const arr = grouped.get(targetId) || [];
      arr.push(row.follower);
      grouped.set(targetId, arr);
    }

    for (const targetId of targets) {
      const blockedOrSelf = new Set<string>([targetId, ...excludedSet]);
      const raw = grouped.get(targetId) || [];
      const uniqueIds = new Set<string>();
      for (const s of raw) {
        if (s?.id && !blockedOrSelf.has(String(s.id))) {
          uniqueIds.add(String(s.id));
        }
      }
      const mutuals = rankAndFormatMutualRows(raw, blockedOrSelf);
      setCachedMutualFollowers(viewerId, targetId, {
        mutuals,
        totalCount: Math.max(uniqueIds.size, mutuals.length),
      });
    }
  } catch (err) {
    console.warn('[followService] prefetchMutualFollowersForSellers exception:', err);
  }
}

/**
 * Batch-prefetches exact listing counts per seller in one lightweight query
 * so the "posts" counter on PublicProfileModal is accurate from frame 0.
 */
export async function prefetchSellerPostsCounts(targetSellerIds: string[]): Promise<void> {
  if (!Array.isArray(targetSellerIds) || targetSellerIds.length === 0) return;

  const targets = Array.from(new Set(targetSellerIds.map(String)))
    .filter((id) => Boolean(id) && !sellerPostsCountCache.has(id))
    .slice(0, 60);

  if (targets.length === 0) return;

  try {
    const { data, error } = await supabase
      .from('listings')
      .select('seller_id')
      .in('seller_id', targets)
      .limit(1500);

    if (error || !Array.isArray(data)) return;

    const counts = new Map<string, number>();
    for (const row of data as any[]) {
      const sid = row?.seller_id ? String(row.seller_id) : '';
      if (!sid) continue;
      counts.set(sid, (counts.get(sid) || 0) + 1);
    }

    for (const targetId of targets) {
      setCachedSellerPostsCount(targetId, counts.get(targetId) || 0);
    }
  } catch (err) {
    console.warn('[followService] prefetchSellerPostsCounts exception:', err);
  }
}
