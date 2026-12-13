import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';
import { sanitizeDisplayName } from '../core/textNormalize';
import { unfollowSeller, removeFollower } from './followService';

export interface BlockedRelationState {
  blockedByMe: string[];
  blockedMe: string[];
  excludedIds: string[];
}

export interface BlockedSellerEntry {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  location?: string | null;
  is_verified?: boolean;
  blocked_at: string;
}

const EMPTY_STATE: BlockedRelationState = {
  blockedByMe: [],
  blockedMe: [],
  excludedIds: [],
};

const STORAGE_KEY_PREFIX = '@nia_blocked_relations_v1_';

let cachedOwnerId: string | null = null;
let cachedState: BlockedRelationState = EMPTY_STATE;
const listeners = new Set<(state: BlockedRelationState) => void>();

function normalizeState(blockedByMe: string[], blockedMe: string[]): BlockedRelationState {
  const cleanByMe = Array.from(new Set(blockedByMe.map(String).filter(Boolean)));
  const cleanBlockedMe = Array.from(new Set(blockedMe.map(String).filter(Boolean)));
  const excludedIds = Array.from(new Set([...cleanByMe, ...cleanBlockedMe]));
  return {
    blockedByMe: cleanByMe,
    blockedMe: cleanBlockedMe,
    excludedIds,
  };
}

function notifyListeners(state: BlockedRelationState) {
  listeners.forEach((cb) => {
    try {
      cb(state);
    } catch {}
  });
}

async function persistCache(ownerId: string, state: BlockedRelationState): Promise<void> {
  try {
    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX}${ownerId}`, JSON.stringify(state));
  } catch {}
}

function commitState(ownerId: string, state: BlockedRelationState) {
  cachedOwnerId = ownerId;
  cachedState = state;
  void persistCache(ownerId, state);
  notifyListeners(state);
}

export function subscribeToBlockChanges(
  listener: (state: BlockedRelationState) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedBlockedRelation(mySellerId?: string | null): BlockedRelationState {
  if (!mySellerId || cachedOwnerId !== mySellerId) {
    return EMPTY_STATE;
  }
  return cachedState;
}

export async function hydrateBlockedRelationFromCache(
  mySellerId: string
): Promise<BlockedRelationState> {
  if (!mySellerId) return EMPTY_STATE;
  if (cachedOwnerId === mySellerId && cachedState.excludedIds.length > 0) {
    return cachedState;
  }

  try {
    const raw = await AsyncStorage.getItem(`${STORAGE_KEY_PREFIX}${mySellerId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      const hydrated = normalizeState(
        Array.isArray(parsed?.blockedByMe) ? parsed.blockedByMe : [],
        Array.isArray(parsed?.blockedMe) ? parsed.blockedMe : []
      );
      cachedOwnerId = mySellerId;
      cachedState = hydrated;
      notifyListeners(hydrated);
      return hydrated;
    }
  } catch {}

  cachedOwnerId = mySellerId;
  cachedState = EMPTY_STATE;
  return EMPTY_STATE;
}

export async function fetchBlockedRelationIds(
  mySellerId: string
): Promise<BlockedRelationState> {
  if (!mySellerId) return EMPTY_STATE;

  try {
    const { data, error } = await supabase
      .from('seller_blocks')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${mySellerId},blocked_id.eq.${mySellerId}`);

    if (error) {
      console.warn('[blockService] fetchBlockedRelationIds warning:', error.message);
      return getCachedBlockedRelation(mySellerId);
    }

    const blockedByMe: string[] = [];
    const blockedMe: string[] = [];

    for (const row of data || []) {
      const blockerId = String((row as any).blocker_id || '');
      const blockedId = String((row as any).blocked_id || '');
      if (!blockerId || !blockedId) continue;

      if (blockerId === mySellerId) {
        blockedByMe.push(blockedId);
      } else if (blockedId === mySellerId) {
        blockedMe.push(blockerId);
      }
    }

    const next = normalizeState(blockedByMe, blockedMe);
    commitState(mySellerId, next);
    return next;
  } catch (err) {
    console.warn('[blockService] fetchBlockedRelationIds exception:', err);
    return getCachedBlockedRelation(mySellerId);
  }
}

export async function fetchBlockedSellersWithProfiles(
  mySellerId: string
): Promise<BlockedSellerEntry[]> {
  if (!mySellerId) return [];

  try {
    const { data: rows, error } = await supabase
      .from('seller_blocks')
      .select('blocked_id, created_at')
      .eq('blocker_id', mySellerId)
      .order('created_at', { ascending: false });

    if (error || !Array.isArray(rows) || rows.length === 0) {
      return [];
    }

    const blockedIds = Array.from(
      new Set(rows.map((r: any) => String(r.blocked_id || '')).filter(Boolean))
    );
    if (blockedIds.length === 0) return [];

    const { data: sellerRows } = await supabase
      .from('sellers')
      .select('id, full_name, avatar_url, location, is_verified')
      .in('id', blockedIds);

    const sellerMap = new Map<string, any>();
    for (const s of sellerRows || []) {
      if (s?.id) sellerMap.set(String(s.id), s);
    }

    return rows
      .map((r: any) => {
        const sid = String(r.blocked_id || '');
        if (!sid) return null;
        const profile = sellerMap.get(sid);
        return {
          id: sid,
          full_name: sanitizeDisplayName(profile?.full_name, 'Nia Member'),
          avatar_url: profile?.avatar_url || null,
          location: profile?.location || null,
          is_verified: Boolean(profile?.is_verified),
          blocked_at: r.created_at || new Date().toISOString(),
        } as BlockedSellerEntry;
      })
      .filter((entry): entry is BlockedSellerEntry => entry !== null);
  } catch (err) {
    console.warn('[blockService] fetchBlockedSellersWithProfiles exception:', err);
    return [];
  }
}

export async function blockSeller(
  blockerId: string,
  blockedId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!blockerId || !blockedId) {
    return { ok: false, error: 'Missing account information.' };
  }
  if (blockerId === blockedId) {
    return { ok: false, error: 'You cannot block your own account.' };
  }

  const prev = getCachedBlockedRelation(blockerId);
  const optimistic = normalizeState([...prev.blockedByMe, blockedId], prev.blockedMe);
  commitState(blockerId, optimistic);

  try {
    const { error } = await supabase
      .from('seller_blocks')
      .upsert(
        { blocker_id: blockerId, blocked_id: blockedId },
        { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true }
      );

    if (error) {
      commitState(blockerId, prev);
      return { ok: false, error: error.message || 'Could not block this account.' };
    }

    // Automatically sever follow relationships in both directions
    await Promise.allSettled([
      unfollowSeller(blockerId, blockedId),
      removeFollower(blockerId, blockedId),
    ]);

    return { ok: true };
  } catch (err: any) {
    commitState(blockerId, prev);
    return { ok: false, error: err?.message || 'Could not block this account.' };
  }
}

export async function unblockSeller(
  blockerId: string,
  blockedId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!blockerId || !blockedId) {
    return { ok: false, error: 'Missing account information.' };
  }

  const prev = getCachedBlockedRelation(blockerId);
  const optimistic = normalizeState(
    prev.blockedByMe.filter((id) => id !== blockedId),
    prev.blockedMe
  );
  commitState(blockerId, optimistic);

  try {
    const { error } = await supabase
      .from('seller_blocks')
      .delete()
      .eq('blocker_id', blockerId)
      .eq('blocked_id', blockedId);

    if (error) {
      commitState(blockerId, prev);
      return { ok: false, error: error.message || 'Could not unblock this account.' };
    }

    return { ok: true };
  } catch (err: any) {
    commitState(blockerId, prev);
    return { ok: false, error: err?.message || 'Could not unblock this account.' };
  }
}

export function clearBlockCache(): void {
  cachedOwnerId = null;
  cachedState = EMPTY_STATE;
  notifyListeners(EMPTY_STATE);
}
