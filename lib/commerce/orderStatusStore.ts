import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';

export type OrderStatus = 'pending' | 'confirmed' | 'completed' | 'declined';

export interface BuyerOrderRecord {
  orderId?: string;
  status: OrderStatus;
  updatedAt: string;
}

const STORAGE_KEY_PREFIX = '@nia_buyer_orders_v1_';
const SESSION_BUCKET = '__session__';

const buyerOrdersByUser = new Map<string, Record<string, BuyerOrderRecord>>();
const listeners = new Set<() => void>();
const inflightHydrations = new Map<string, Promise<void>>();

export const normalizeOrderStatus = (raw?: string | null): OrderStatus => {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'confirmed' ||
    normalized === 'completed' ||
    normalized === 'declined' ||
    normalized === 'pending'
  ) {
    return normalized;
  }
  return 'pending';
};

const notifyListeners = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {}
  });
};

const getBucketKey = (buyerId?: string | null): string => {
  const trimmed = String(buyerId || '').trim();
  return trimmed || SESSION_BUCKET;
};

const persistBucket = async (buyerId: string, map: Record<string, BuyerOrderRecord>) => {
  if (!buyerId || buyerId === SESSION_BUCKET) return;
  try {
    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX}${buyerId}`, JSON.stringify(map));
  } catch {}
};

/**
 * Hydrates a buyer's order statuses from local cache first for instant UI feedback,
 * then reconciles with the latest direct_order rows in Supabase.
 */
export const hydrateBuyerOrders = async (buyerId: string): Promise<void> => {
  const cleanId = String(buyerId || '').trim();
  if (!cleanId) return;

  const existingPromise = inflightHydrations.get(cleanId);
  if (existingPromise) {
    return existingPromise;
  }

  const run = async () => {
    try {
      const cachedRaw = await AsyncStorage.getItem(`${STORAGE_KEY_PREFIX}${cleanId}`);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && typeof parsed === 'object') {
          const current = buyerOrdersByUser.get(cleanId) || {};
          const merged: Record<string, BuyerOrderRecord> = { ...parsed, ...current };
          buyerOrdersByUser.set(cleanId, merged);
          notifyListeners();
        }
      }
    } catch {}

    try {
      const { data, error } = await supabase
        .from('buyer_leads')
        .select('id, matched_listing_id, order_status, updated_at, created_at')
        .eq('buyer_id', cleanId)
        .eq('status', 'direct_order')
        .order('created_at', { ascending: false })
        .limit(60);

      if (!error && Array.isArray(data)) {
        const nextMap: Record<string, BuyerOrderRecord> = {};
        for (const row of data) {
          const listingId = row?.matched_listing_id ? String(row.matched_listing_id) : '';
          if (!listingId || nextMap[listingId]) continue;
          nextMap[listingId] = {
            orderId: row?.id ? String(row.id) : undefined,
            status: normalizeOrderStatus(row?.order_status),
            updatedAt: String(row?.updated_at || row?.created_at || new Date().toISOString()),
          };
        }
        buyerOrdersByUser.set(cleanId, nextMap);
        notifyListeners();
        await persistBucket(cleanId, nextMap);
      }
    } catch {}
  };

  const promise = run().finally(() => {
    inflightHydrations.delete(cleanId);
  });
  inflightHydrations.set(cleanId, promise);
  return promise;
};

/**
 * Updates local buyer order state immediately (and persists to AsyncStorage when
 * signed in) so ListingDetailModal reflects changes instantaneously.
 */
export const setLocalBuyerOrderStatus = (
  buyerId: string | null | undefined,
  listingId: string,
  status: OrderStatus,
  orderId?: string
): void => {
  const cleanListingId = String(listingId || '').trim();
  if (!cleanListingId) return;

  const bucket = getBucketKey(buyerId);
  const currentMap = buyerOrdersByUser.get(bucket) || {};
  const nextMap: Record<string, BuyerOrderRecord> = {
    ...currentMap,
    [cleanListingId]: {
      orderId: orderId || currentMap[cleanListingId]?.orderId,
      status,
      updatedAt: new Date().toISOString(),
    },
  };
  buyerOrdersByUser.set(bucket, nextMap);
  notifyListeners();

  if (bucket !== SESSION_BUCKET) {
    void persistBucket(bucket, nextMap);
  }
};

/**
 * Returns the latest known order status for a given buyer + listing pair,
 * falling back to session state if the user placed an order before signing in.
 */
export const getBuyerOrderStatus = (
  buyerId: string | null | undefined,
  listingId: string | null | undefined
): OrderStatus | null => {
  const cleanListingId = String(listingId || '').trim();
  if (!cleanListingId) return null;

  const bucket = getBucketKey(buyerId);
  const bucketMap = buyerOrdersByUser.get(bucket);
  if (bucketMap?.[cleanListingId]?.status) {
    return bucketMap[cleanListingId].status;
  }

  if (bucket !== SESSION_BUCKET) {
    const sessionMap = buyerOrdersByUser.get(SESSION_BUCKET);
    if (sessionMap?.[cleanListingId]?.status) {
      return sessionMap[cleanListingId].status;
    }
  }

  return null;
};

export const subscribeBuyerOrderStatuses = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Persists a seller's order status transition ('confirmed', 'completed', or
 * 'declined') in public.buyer_leads.
 */
export const updateSellerOrderStatus = async (
  leadId: string,
  nextStatus: OrderStatus
): Promise<{ ok: boolean; error?: string }> => {
  const cleanLeadId = String(leadId || '').trim();
  if (!cleanLeadId) {
    return { ok: false, error: 'Missing order ID.' };
  }

  try {
    const { data, error } = await supabase
      .from('buyer_leads')
      .update({
        order_status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', cleanLeadId)
      .select('id, order_status')
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message || 'Could not update order status.' };
    }
    if (!data?.id) {
      return { ok: false, error: 'Order record was not found or could not be updated.' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not update order status.' };
  }
};
