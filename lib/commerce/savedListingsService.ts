import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';

const MAX_SAVED_LISTINGS = 200;

const getSavedStorageKey = (sellerId?: string | null): string =>
  `@nia_saved_listings_v1_${sellerId ? String(sellerId) : 'guest'}`;

export const normalizeSavedIds = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const id = String(item || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_SAVED_LISTINGS) break;
  }
  return out;
};

export const loadSavedListingIds = async (sellerId?: string | null): Promise<string[]> => {
  try {
    const raw = await AsyncStorage.getItem(getSavedStorageKey(sellerId));
    if (!raw) return [];
    return normalizeSavedIds(JSON.parse(raw));
  } catch {
    return [];
  }
};

export const persistSavedListingIds = async (
  sellerId: string | null | undefined,
  ids: string[]
): Promise<void> => {
  try {
    const clean = normalizeSavedIds(ids);
    await AsyncStorage.setItem(getSavedStorageKey(sellerId), JSON.stringify(clean));
  } catch {}
};

export const toggleSavedListingId = (
  currentIds: string[],
  listingId: string
): { nextIds: string[]; isNowSaved: boolean } => {
  const cleanId = String(listingId || '').trim();
  const normalized = normalizeSavedIds(currentIds);
  if (!cleanId) return { nextIds: normalized, isNowSaved: false };
  const exists = normalized.includes(cleanId);
  if (exists) {
    return {
      nextIds: normalized.filter((id) => id !== cleanId),
      isNowSaved: false,
    };
  }
  return {
    nextIds: [cleanId, ...normalized].slice(0, MAX_SAVED_LISTINGS),
    isNowSaved: true,
  };
};

export const fetchSavedListingsByIds = async (ids: string[]): Promise<any[]> => {
  const cleanIds = normalizeSavedIds(ids);
  if (cleanIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from('listings')
      .select(
        '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
      )
      .in('id', cleanIds);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
};
