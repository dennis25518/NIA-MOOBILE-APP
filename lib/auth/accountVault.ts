import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';

export const MAX_SAVED_ACCOUNTS = 5;
const VAULT_STORAGE_KEY = '@nia_saved_accounts_v1';

export interface SavedAccountEntry {
  userId: string;
  fullName: string;
  avatarUrl?: string | null;
  phone?: string | null;
  isVerified?: boolean;
  accessToken: string;
  refreshToken: string;
  lastActiveAt: number;
}

export interface AccountSwitchResult {
  success: boolean;
  seller?: any;
  expired?: boolean;
  deleted?: boolean;
  phone?: string | null;
  error?: string;
}

let cachedAccounts: SavedAccountEntry[] | null = null;
const listeners = new Set<(accounts: SavedAccountEntry[]) => void>();

function notifyListeners(accounts: SavedAccountEntry[]) {
  listeners.forEach((listener) => {
    try {
      listener(accounts);
    } catch {}
  });
}

function normalizePhoneKey(phone?: string | null): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) return '';
  if (digits.length === 10 && digits.startsWith('0')) {
    digits = `255${digits.slice(1)}`;
  }
  return digits;
}

function normalizeEntries(rawList: any[]): SavedAccountEntry[] {
  const byId = new Map<string, SavedAccountEntry>();

  for (const item of rawList || []) {
    if (!item || typeof item !== 'object') continue;
    const userId = String(item.userId || '').trim();
    const accessToken = String(item.accessToken || '').trim();
    const refreshToken = String(item.refreshToken || '').trim();
    if (!userId || !accessToken || !refreshToken) continue;

    const entry: SavedAccountEntry = {
      userId,
      fullName: String(item.fullName || 'Nia Seller').trim() || 'Nia Seller',
      avatarUrl: item.avatarUrl ? String(item.avatarUrl) : null,
      phone: item.phone ? String(item.phone) : null,
      isVerified: Boolean(item.isVerified),
      accessToken,
      refreshToken,
      lastActiveAt: Number(item.lastActiveAt) || Date.now(),
    };

    const existing = byId.get(userId);
    if (!existing || entry.lastActiveAt >= existing.lastActiveAt) {
      byId.set(userId, entry);
    }
  }

  // Deduplicate by normalized phone number, keeping the newest entry
  const sortedById = Array.from(byId.values()).sort(
    (a, b) => b.lastActiveAt - a.lastActiveAt
  );
  const seenPhones = new Set<string>();
  const deduped: SavedAccountEntry[] = [];

  for (const entry of sortedById) {
    const phoneKey = normalizePhoneKey(entry.phone);
    if (phoneKey) {
      if (seenPhones.has(phoneKey)) continue;
      seenPhones.add(phoneKey);
    }
    deduped.push(entry);
  }

  return deduped.slice(0, MAX_SAVED_ACCOUNTS);
}

async function persistVault(accounts: SavedAccountEntry[]): Promise<SavedAccountEntry[]> {
  const normalized = normalizeEntries(accounts);
  cachedAccounts = normalized;
  try {
    await AsyncStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.warn('[accountVault] persist warning:', err);
  }
  notifyListeners(normalized);
  return normalized;
}

export function subscribeToSavedAccounts(
  listener: (accounts: SavedAccountEntry[]) => void
): () => void {
  listeners.add(listener);
  if (cachedAccounts) {
    try {
      listener(cachedAccounts);
    } catch {}
  }
  return () => {
    listeners.delete(listener);
  };
}

export async function getSavedAccounts(): Promise<SavedAccountEntry[]> {
  if (cachedAccounts) {
    return cachedAccounts;
  }
  try {
    const raw = await AsyncStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) {
      cachedAccounts = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    const normalized = Array.isArray(parsed) ? normalizeEntries(parsed) : [];
    cachedAccounts = normalized;
    if (Array.isArray(parsed) && normalized.length !== parsed.length) {
      void persistVault(normalized);
    }
    return normalized;
  } catch {
    cachedAccounts = [];
    return [];
  }
}

export async function upsertSavedAccount(params: {
  seller: any;
  accessToken: string;
  refreshToken: string;
}): Promise<SavedAccountEntry[]> {
  const userId = String(params.seller?.id || '').trim();
  const accessToken = String(params.accessToken || '').trim();
  const refreshToken = String(params.refreshToken || '').trim();
  if (!userId || !accessToken || !refreshToken) {
    return getSavedAccounts();
  }

  const current = await getSavedAccounts();
  const existing = current.find((a) => a.userId === userId);
  const fullName =
    String(params.seller?.full_name || existing?.fullName || 'Nia Seller').trim() || 'Nia Seller';
  const avatarUrl =
    params.seller?.avatar_url !== undefined
      ? params.seller.avatar_url || null
      : existing?.avatarUrl ?? null;
  const phone =
    params.seller?.phone !== undefined
      ? params.seller.phone || null
      : existing?.phone ?? null;
  const isVerified =
    params.seller?.is_verified !== undefined
      ? Boolean(params.seller.is_verified)
      : Boolean(existing?.isVerified);

  const nextEntry: SavedAccountEntry = {
    userId,
    fullName,
    avatarUrl,
    phone,
    isVerified,
    accessToken,
    refreshToken,
    lastActiveAt: Date.now(),
  };

  const remaining = current.filter((a) => a.userId !== userId);
  return persistVault([nextEntry, ...remaining].slice(0, MAX_SAVED_ACCOUNTS));
}

export async function syncCurrentSessionToVault(seller?: any): Promise<SavedAccountEntry[]> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    const uid = String(seller?.id || session?.user?.id || '').trim();
    if (!uid || !session?.access_token || !session?.refresh_token) {
      return getSavedAccounts();
    }

    const current = await getSavedAccounts();
    const existing = current.find((a) => a.userId === uid);
    return upsertSavedAccount({
      seller: seller || {
        id: uid,
        full_name: existing?.fullName || 'Nia Seller',
        avatar_url: existing?.avatarUrl ?? null,
        phone: existing?.phone ?? null,
        is_verified: existing?.isVerified ?? false,
      },
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    });
  } catch {
    return getSavedAccounts();
  }
}

export async function updateSavedAccountTokens(
  userId: string,
  accessToken: string,
  refreshToken: string
): Promise<void> {
  const uid = String(userId || '').trim();
  const at = String(accessToken || '').trim();
  const rt = String(refreshToken || '').trim();
  if (!uid || !at || !rt) return;

  const current = await getSavedAccounts();
  const idx = current.findIndex((a) => a.userId === uid);
  if (idx === -1) return;

  const updated = [...current];
  updated[idx] = {
    ...updated[idx],
    accessToken: at,
    refreshToken: rt,
    lastActiveAt: Date.now(),
  };
  await persistVault(updated);
}

export async function updateSavedAccountProfile(seller: any): Promise<SavedAccountEntry[]> {
  const uid = String(seller?.id || '').trim();
  if (!uid) return getSavedAccounts();

  const current = await getSavedAccounts();
  const idx = current.findIndex((a) => a.userId === uid);
  if (idx === -1) return current;

  const updated = [...current];
  const prev = updated[idx];
  updated[idx] = {
    ...prev,
    fullName:
      seller?.full_name !== undefined
        ? String(seller.full_name || prev.fullName).trim() || prev.fullName
        : prev.fullName,
    avatarUrl:
      seller?.avatar_url !== undefined ? seller.avatar_url || null : prev.avatarUrl,
    phone: seller?.phone !== undefined ? seller.phone || null : prev.phone,
    isVerified:
      seller?.is_verified !== undefined ? Boolean(seller.is_verified) : prev.isVerified,
  };
  return persistVault(updated);
}

export async function removeSavedAccount(userId: string): Promise<SavedAccountEntry[]> {
  const uid = String(userId || '').trim();
  if (!uid) return getSavedAccounts();
  const current = await getSavedAccounts();
  return persistVault(current.filter((a) => a.userId !== uid));
}

export async function clearDeletedAccountLocalData(
  userId: string
): Promise<SavedAccountEntry[]> {
  const uid = String(userId || '').trim();
  if (!uid) return getSavedAccounts();
  const remaining = await removeSavedAccount(uid);
  try {
    await AsyncStorage.multiRemove([
      `@nia_saved_listings_v1_${uid}`,
      `@nia_blocked_relations_v1_${uid}`,
    ]);
  } catch {}
  return remaining;
}

/**
 * Checks all saved accounts against the live `sellers` table and silently
 * removes any account that was deleted on the server (along with its local caches).
 * Never removes accounts if offline or if the query returns an error.
 */
export async function pruneDeletedSavedAccounts(): Promise<SavedAccountEntry[]> {
  const accounts = await getSavedAccounts();
  if (accounts.length === 0) return [];

  try {
    const ids = accounts.map((a) => a.userId);
    const { data, error } = await supabase
      .from('sellers')
      .select('id')
      .in('id', ids);

    if (error || !Array.isArray(data)) {
      return accounts;
    }

    const liveIds = new Set(data.map((row: any) => String(row.id)));
    const deadIds = ids.filter((id) => !liveIds.has(id));
    if (deadIds.length === 0) {
      return accounts;
    }

    for (const deadId of deadIds) {
      try {
        await AsyncStorage.multiRemove([
          `@nia_saved_listings_v1_${deadId}`,
          `@nia_blocked_relations_v1_${deadId}`,
        ]);
      } catch {}
    }

    return persistVault(accounts.filter((a) => liveIds.has(a.userId)));
  } catch {
    return accounts;
  }
}

export async function switchToSavedAccount(
  targetUserId: string
): Promise<AccountSwitchResult> {
  const uid = String(targetUserId || '').trim();
  if (!uid) {
    return { success: false, error: 'Missing target account ID.' };
  }

  let previousSession: { access_token: string; refresh_token: string } | null = null;
  try {
    const { data: currentData } = await supabase.auth.getSession();
    const curSession = currentData?.session;
    if (curSession?.user?.id && curSession.access_token && curSession.refresh_token) {
      previousSession = {
        access_token: curSession.access_token,
        refresh_token: curSession.refresh_token,
      };
      await updateSavedAccountTokens(
        curSession.user.id,
        curSession.access_token,
        curSession.refresh_token
      );
    }
  } catch {}

  const accounts = await getSavedAccounts();
  const target = accounts.find((a) => a.userId === uid);
  if (!target) {
    return { success: false, deleted: true, error: 'This account is no longer available.' };
  }

  try {
    const { data, error } = await supabase.auth.setSession({
      access_token: target.accessToken,
      refresh_token: target.refreshToken,
    });

    if (error || !data?.session) {
      const errMsg = String(error?.message || '').toLowerCase();
      const isDeleted =
        errMsg.includes('user not found') ||
        errMsg.includes('user_not_found') ||
        errMsg.includes('does not exist');

      if (isDeleted) {
        await clearDeletedAccountLocalData(uid);
        if (previousSession) {
          try {
            await supabase.auth.setSession(previousSession);
          } catch {}
        }
        return {
          success: false,
          deleted: true,
          error: 'This account is no longer available.',
        };
      }

      if (previousSession) {
        try {
          await supabase.auth.setSession(previousSession);
        } catch {}
      }
      return {
        success: false,
        expired: true,
        phone: target.phone || null,
        error: 'Please sign in again to use this account.',
      };
    }

    const { data: freshSeller, error: sellerErr } = await supabase
      .from('sellers')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (!freshSeller && !sellerErr) {
      await clearDeletedAccountLocalData(uid);
      if (previousSession) {
        try {
          await supabase.auth.setSession(previousSession);
        } catch {}
      } else {
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {}
      }
      return {
        success: false,
        deleted: true,
        error: 'This account is no longer available.',
      };
    }

    const resolvedSeller = freshSeller || {
      id: uid,
      full_name: target.fullName,
      avatar_url: target.avatarUrl || null,
      phone: target.phone || null,
      is_verified: Boolean(target.isVerified),
      onboarding_completed: true,
    };

    await upsertSavedAccount({
      seller: resolvedSeller,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    return {
      success: true,
      seller: resolvedSeller,
    };
  } catch (err: any) {
    if (previousSession) {
      try {
        await supabase.auth.setSession(previousSession);
      } catch {}
    }
    return {
      success: false,
      expired: true,
      phone: target.phone || null,
      error: err?.message || 'Could not switch accounts right now.',
    };
  }
}

export async function switchToNextLiveAccount(
  excludeUserId?: string
): Promise<{ seller: any; remainingAccounts: SavedAccountEntry[] } | null> {
  const excluded = String(excludeUserId || '').trim();
  const candidates = (await getSavedAccounts()).filter(
    (entry) => entry.userId && entry.userId !== excluded
  );

  for (const candidate of candidates) {
    const res = await switchToSavedAccount(candidate.userId);
    if (res.success && res.seller) {
      return {
        seller: res.seller,
        remainingAccounts: await getSavedAccounts(),
      };
    }
  }

  return null;
}
