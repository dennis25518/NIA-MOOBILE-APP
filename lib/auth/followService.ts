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
