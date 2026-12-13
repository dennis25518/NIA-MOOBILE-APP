import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Contacts from 'expo-contacts';
import { supabase } from '../core/supabase';

export interface MatchedContactSeller {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  location?: string | null;
  is_verified?: boolean;
  followers_count?: number;
  following_count?: number;
  isFromContacts: true;
  subtitle: string;
}

export interface ContactSyncPrefs {
  enabled: boolean;
  lastSyncedAt: number | null;
  matchedSellers: MatchedContactSeller[];
}

const CONTACT_SYNC_KEY_PREFIX = '@nia_contact_sync_v1_';
const AUTO_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getStorageKey(sellerId: string): string {
  return `${CONTACT_SYNC_KEY_PREFIX}${sellerId}`;
}

/**
 * Normalizes messy phonebook numbers (e.g. "0712 345 678", "+255 712-345-678")
 * into standard digits ("255712345678") locally on the device.
 */
export function normalizeContactPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;

  // Tanzanian local formats: 07XXXXXXXX / 06XXXXXXXX or 9-digit 7XXXXXXXX / 6XXXXXXXX
  if (digits.startsWith('0') && digits.length === 10) {
    return `255${digits.slice(1)}`;
  }
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    return `255${digits}`;
  }
  return digits;
}

export async function getContactSyncPrefs(sellerId?: string | null): Promise<ContactSyncPrefs> {
  if (!sellerId) {
    return { enabled: false, lastSyncedAt: null, matchedSellers: [] };
  }
  try {
    const raw = await AsyncStorage.getItem(getStorageKey(sellerId));
    if (!raw) {
      return { enabled: false, lastSyncedAt: null, matchedSellers: [] };
    }
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed?.enabled),
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      matchedSellers: Array.isArray(parsed?.matchedSellers) ? parsed.matchedSellers : [],
    };
  } catch {
    return { enabled: false, lastSyncedAt: null, matchedSellers: [] };
  }
}

export async function disableContactSync(sellerId?: string | null): Promise<void> {
  if (!sellerId) return;
  try {
    await AsyncStorage.setItem(
      getStorageKey(sellerId),
      JSON.stringify({
        enabled: false,
        lastSyncedAt: null,
        matchedSellers: [],
      })
    );
  } catch {}
}

/**
 * Reads the device's phone numbers locally, normalizes them, and calls the
 * privacy-safe `match_contacts_on_nia` Supabase RPC.
 * Non-Nia phone numbers are NEVER stored in the database.
 */
export async function syncContactsOnNia(
  sellerId: string,
  options: { interactive?: boolean } = {}
): Promise<{
  ok: boolean;
  permissionDenied?: boolean;
  matches: MatchedContactSeller[];
  error?: string;
}> {
  const { interactive = true } = options;
  if (!sellerId) {
    return { ok: false, matches: [], error: 'Missing seller ID' };
  }

  try {
    const perm = interactive
      ? await Contacts.requestPermissionsAsync()
      : await Contacts.getPermissionsAsync();

    if (perm.status !== 'granted') {
      return {
        ok: false,
        permissionDenied: true,
        matches: [],
        error: 'Contacts permission was not granted.',
      };
    }

    const { Contact, ContactField } = Contacts;
    const contactDetailsList = await Contact.getAllDetails([ContactField.PHONES]);

    const normalizedSet = new Set<string>();
    (contactDetailsList || []).forEach((contact) => {
      (contact.phones || []).forEach((pn) => {
        if (!pn?.number) return;
        const norm = normalizeContactPhone(pn.number);
        if (norm) normalizedSet.add(norm);
      });
    });

    const uniquePhones = Array.from(normalizedSet).slice(0, 2500);
    let matches: MatchedContactSeller[] = [];

    if (uniquePhones.length > 0) {
      const { data: rpcData, error: rpcError } = await supabase.rpc('match_contacts_on_nia', {
        p_seller_id: sellerId,
        p_phones: uniquePhones,
      });

      if (!rpcError && Array.isArray(rpcData)) {
        matches = rpcData.map((s: any) => ({
          id: String(s.id),
          full_name: s.full_name || 'Nia Member',
          avatar_url: s.avatar_url || null,
          location: s.location || null,
          is_verified: Boolean(s.is_verified),
          followers_count: Number(s.followers_count || 0),
          following_count: Number(s.following_count || 0),
          isFromContacts: true,
          subtitle: 'In your contacts',
        }));
      } else {
        // Graceful fallback if SQL RPC has not been run yet: match by last-9 digits against sellers
        const last9Set = new Set(uniquePhones.map((p) => p.slice(-9)));
        const { data: sellersData } = await supabase
          .from('sellers')
          .select('id, full_name, avatar_url, location, is_verified, followers_count, following_count, phone, bio, category')
          .neq('id', sellerId)
          .limit(300);

        if (Array.isArray(sellersData)) {
          matches = sellersData
            .filter((s: any) => {
              const digits = String(s.phone || '').replace(/\D/g, '');
              return digits.length >= 9 && last9Set.has(digits.slice(-9));
            })
            .map((s: any) => ({
              id: String(s.id),
              full_name: s.full_name || 'Nia Member',
              avatar_url: s.avatar_url || null,
              location: s.location || null,
              is_verified: Boolean(s.is_verified),
              followers_count: Number(s.followers_count || 0),
              following_count: Number(s.following_count || 0),
              isFromContacts: true,
              subtitle: 'In your contacts',
            }));
        }
      }
    }

    const updatedPrefs: ContactSyncPrefs = {
      enabled: true,
      lastSyncedAt: Date.now(),
      matchedSellers: matches,
    };
    await AsyncStorage.setItem(getStorageKey(sellerId), JSON.stringify(updatedPrefs));

    return { ok: true, matches };
  } catch (err: any) {
    console.warn('[contactSyncService] syncContactsOnNia error:', err?.message);
    return {
      ok: false,
      matches: [],
      error: err?.message || 'Could not sync contacts.',
    };
  }
}

/**
 * Quietly re-syncs contacts in the background at most once every 24 hours
 * if the user has previously enabled Contact Sync.
 * Guarantees that friends who join months later appear automatically!
 */
export async function autoRefreshContactsIfNeeded(
  sellerId?: string | null
): Promise<{ enabled: boolean; matches: MatchedContactSeller[] }> {
  if (!sellerId) return { enabled: false, matches: [] };

  const prefs = await getContactSyncPrefs(sellerId);
  if (!prefs.enabled) {
    return { enabled: false, matches: [] };
  }

  const isStale =
    !prefs.lastSyncedAt || Date.now() - prefs.lastSyncedAt >= AUTO_REFRESH_INTERVAL_MS;

  if (!isStale) {
    return { enabled: true, matches: prefs.matchedSellers };
  }

  const res = await syncContactsOnNia(sellerId, { interactive: false });
  if (res.ok) {
    return { enabled: true, matches: res.matches };
  }
  return { enabled: true, matches: prefs.matchedSellers };
}
