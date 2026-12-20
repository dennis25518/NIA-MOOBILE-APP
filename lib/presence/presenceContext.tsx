import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';
import { SellerProfile } from '../../types/marketplace';

const PRESENCE_CHANNEL_NAME = 'nia-online-presence';
const PRESENCE_PREF_KEY_PREFIX = '@nia_show_online_status_v1_';
const LAST_SEEN_CACHE_TTL_MS = 60_000;
const FORTY_EIGHT_HOURS_MS = 48 * 3600 * 1000;

interface CachedLastSeen {
  lastSeenAt: string | null;
  showOnlineStatus: boolean;
  fetchedAt: number;
}

interface PresenceContextValue {
  currentUserId: string | null;
  onlineUserIds: Set<string>;
  showOnlineStatus: boolean;
  setShowOnlineStatus: (next: boolean) => Promise<void>;
  fetchUserLastSeen: (
    userId: string
  ) => Promise<{ lastSeenAt: string | null; showOnlineStatus: boolean }>;
  getCachedLastSeen: (
    userId: string
  ) => { lastSeenAt: string | null; showOnlineStatus: boolean } | null;
}

const DEFAULT_CONTEXT: PresenceContextValue = {
  currentUserId: null,
  onlineUserIds: new Set<string>(),
  showOnlineStatus: true,
  setShowOnlineStatus: async () => {},
  fetchUserLastSeen: async () => ({ lastSeenAt: null, showOnlineStatus: true }),
  getCachedLastSeen: () => null,
};

const PresenceContext = createContext<PresenceContextValue>(DEFAULT_CONTEXT);

export const formatActivityLabel = (
  isOnline: boolean,
  lastSeenAt?: string | null
): string | null => {
  if (isOnline) return 'Online';
  if (!lastSeenAt) return null;
  const ts = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffMs = Math.max(0, Date.now() - ts);
  if (diffMs > FORTY_EIGHT_HOURS_MS) return null;

  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Active just now';
  if (mins < 60) return `Active ${mins}m ago`;

  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs}h ago`;
  return 'Active yesterday';
};

const touchSellerPresence = async (
  sellerId: string,
  showStatus?: boolean
): Promise<void> => {
  if (!sellerId) return;
  try {
    await supabase.rpc('touch_seller_presence', {
      p_seller_id: sellerId,
      p_show_online_status:
        typeof showStatus === 'boolean' ? showStatus : null,
    });
  } catch {}
};

export const PresenceProvider: React.FC<{
  currentSeller: SellerProfile | null;
  children: React.ReactNode;
}> = ({ currentSeller, children }) => {
  const sellerId = currentSeller?.id ? String(currentSeller.id).trim() : null;
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set<string>()
  );
  const [showOnlineStatus, setShowOnlineStatusState] = useState<boolean>(
    currentSeller?.show_online_status !== false
  );

  const showOnlineStatusRef = useRef(showOnlineStatus);
  showOnlineStatusRef.current = showOnlineStatus;
  const appStateRef = useRef<string>(AppState.currentState || 'active');
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastSeenCacheRef = useRef<Map<string, CachedLastSeen>>(new Map());
  const inflightLastSeenRef = useRef<
    Map<string, Promise<{ lastSeenAt: string | null; showOnlineStatus: boolean }>>
  >(new Map());

  // Sync persisted local toggle preference
  useEffect(() => {
    if (!sellerId) {
      setShowOnlineStatusState(true);
      return;
    }
    const fallback = currentSeller?.show_online_status !== false;
    setShowOnlineStatusState(fallback);
    void AsyncStorage.getItem(`${PRESENCE_PREF_KEY_PREFIX}${sellerId}`)
      .then((val) => {
        if (val === 'false') setShowOnlineStatusState(false);
        else if (val === 'true') setShowOnlineStatusState(true);
      })
      .catch(() => {});
  }, [sellerId, currentSeller?.show_online_status]);

  // Join shared Realtime Presence channel & handle foreground/background lifecycle
  useEffect(() => {
    if (!sellerId) {
      setOnlineUserIds(new Set());
      return;
    }

    let isSubscribed = false;
    const channel = supabase.channel(PRESENCE_CHANNEL_NAME, {
      config: { presence: { key: sellerId } },
    });
    channelRef.current = channel;

    const rebuildOnlineSet = () => {
      try {
        const state = channel.presenceState() as Record<string, any[]>;
        const nextSet = new Set<string>();
        for (const key of Object.keys(state || {})) {
          const entries = state[key];
          if (Array.isArray(entries) && entries.length > 0) {
            nextSet.add(String(key));
          }
        }
        setOnlineUserIds(nextSet);
      } catch {}
    };

    const syncOwnTracking = () => {
      if (!isSubscribed) return;
      if (
        appStateRef.current === 'active' &&
        showOnlineStatusRef.current
      ) {
        void channel
          .track({ user_id: sellerId, online_at: new Date().toISOString() })
          .catch(() => {});
        void touchSellerPresence(sellerId);
      } else {
        void channel.untrack().catch(() => {});
      }
    };

    channel
      .on('presence', { event: 'sync' }, rebuildOnlineSet)
      .on('presence', { event: 'join' }, rebuildOnlineSet)
      .on('presence', { event: 'leave' }, rebuildOnlineSet)
      .subscribe((status) => {
        isSubscribed = status === 'SUBSCRIBED';
        if (isSubscribed) {
          rebuildOnlineSet();
          syncOwnTracking();
        }
      });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === 'active' && prev !== 'active') {
        syncOwnTracking();
      } else if (nextState !== 'active' && prev === 'active') {
        if (isSubscribed) {
          void channel.untrack().catch(() => {});
        }
        if (showOnlineStatusRef.current) {
          void touchSellerPresence(sellerId);
        }
      }
    });

    return () => {
      appStateSub.remove();
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
      if (showOnlineStatusRef.current) {
        void touchSellerPresence(sellerId);
      }
      try {
        void channel.untrack().catch(() => {});
        void supabase.removeChannel(channel);
      } catch {}
    };
  }, [sellerId]);

  const setShowOnlineStatus = useCallback(
    async (next: boolean) => {
      setShowOnlineStatusState(next);
      showOnlineStatusRef.current = next;
      if (!sellerId) return;

      await AsyncStorage.setItem(
        `${PRESENCE_PREF_KEY_PREFIX}${sellerId}`,
        next ? 'true' : 'false'
      ).catch(() => {});

      const ch = channelRef.current;
      if (ch) {
        if (next && appStateRef.current === 'active') {
          void ch
            .track({ user_id: sellerId, online_at: new Date().toISOString() })
            .catch(() => {});
        } else {
          void ch.untrack().catch(() => {});
        }
      }
      await touchSellerPresence(sellerId, next);
    },
    [sellerId]
  );

  const getCachedLastSeen = useCallback((userId: string) => {
    const clean = String(userId || '').trim();
    if (!clean) return null;
    const hit = lastSeenCacheRef.current.get(clean);
    if (!hit) return null;
    return {
      lastSeenAt: hit.lastSeenAt,
      showOnlineStatus: hit.showOnlineStatus,
    };
  }, []);

  const fetchUserLastSeen = useCallback(async (userId: string) => {
    const clean = String(userId || '').trim();
    if (!clean) {
      return { lastSeenAt: null, showOnlineStatus: true };
    }

    const existing = lastSeenCacheRef.current.get(clean);
    if (existing && Date.now() - existing.fetchedAt < LAST_SEEN_CACHE_TTL_MS) {
      return {
        lastSeenAt: existing.lastSeenAt,
        showOnlineStatus: existing.showOnlineStatus,
      };
    }

    const inflight = inflightLastSeenRef.current.get(clean);
    if (inflight) return inflight;

    const req = (async () => {
      try {
        const { data } = await supabase
          .from('sellers')
          .select('last_seen_at, show_online_status')
          .eq('id', clean)
          .maybeSingle();

        const record = {
          lastSeenAt: data?.last_seen_at ? String(data.last_seen_at) : null,
          showOnlineStatus: data?.show_online_status !== false,
        };
        lastSeenCacheRef.current.set(clean, {
          ...record,
          fetchedAt: Date.now(),
        });
        return record;
      } catch {
        return { lastSeenAt: null, showOnlineStatus: true };
      } finally {
        inflightLastSeenRef.current.delete(clean);
      }
    })();

    inflightLastSeenRef.current.set(clean, req);
    return req;
  }, []);

  const value = useMemo<PresenceContextValue>(
    () => ({
      currentUserId: sellerId,
      onlineUserIds,
      showOnlineStatus,
      setShowOnlineStatus,
      fetchUserLastSeen,
      getCachedLastSeen,
    }),
    [
      sellerId,
      onlineUserIds,
      showOnlineStatus,
      setShowOnlineStatus,
      fetchUserLastSeen,
      getCachedLastSeen,
    ]
  );

  return (
    <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
  );
};

export const usePresence = (): PresenceContextValue => useContext(PresenceContext);

export const useUserPresence = (
  userId?: string | null,
  hints?: { lastSeenAt?: string | null; showOnlineStatus?: boolean | null }
): { isOnline: boolean; label: string | null } => {
  const {
    currentUserId,
    onlineUserIds,
    showOnlineStatus: myShowStatus,
    fetchUserLastSeen,
    getCachedLastSeen,
  } = usePresence();

  const cleanId = userId ? String(userId).trim() : '';
  const isSelf = Boolean(cleanId && currentUserId && cleanId === currentUserId);
  const canReveal = Boolean(cleanId && myShowStatus && !isSelf);

  const isTrackedOnline = canReveal ? onlineUserIds.has(cleanId) : false;

  const [fetchedRecord, setFetchedRecord] = useState<{
    lastSeenAt: string | null;
    showOnlineStatus: boolean;
  } | null>(() => (cleanId ? getCachedLastSeen(cleanId) : null));

  useEffect(() => {
    if (!canReveal) {
      setFetchedRecord(null);
      return;
    }

    const cached = getCachedLastSeen(cleanId);
    if (cached) {
      setFetchedRecord(cached);
    }

    let active = true;
    void fetchUserLastSeen(cleanId).then((res) => {
      if (active) setFetchedRecord(res);
    });
    return () => {
      active = false;
    };
  }, [cleanId, canReveal, fetchUserLastSeen, getCachedLastSeen]);

  const targetAllowsStatus =
    fetchedRecord?.showOnlineStatus !== false && hints?.showOnlineStatus !== false;

  if (!canReveal || !targetAllowsStatus) {
    return { isOnline: false, label: null };
  }

  if (isTrackedOnline) {
    return { isOnline: true, label: 'Online' };
  }

  const effectiveLastSeen = fetchedRecord?.lastSeenAt || hints?.lastSeenAt || null;
  return {
    isOnline: false,
    label: formatActivityLabel(false, effectiveLastSeen),
  };
};
