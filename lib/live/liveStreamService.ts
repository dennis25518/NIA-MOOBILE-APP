import { supabase } from '../core/supabase';
import { sanitizeDisplayName } from '../core/textNormalize';
import { sendPushNotification } from '../notifications/pushService';

export const MAX_LIVE_COHOSTS = 5;

export interface LiveStreamRecord {
  id: string;
  room_name: string;
  host_seller_id: string;
  host_name?: string | null;
  host_avatar?: string | null;
  host_verified?: boolean;
  host_location?: string | null;
  title?: string | null;
  cover_image?: string | null;
  pinned_listing_id?: string | null;
  pinned_listing_title?: string | null;
  pinned_listing_price_tzs?: number | null;
  pinned_listing_image?: string | null;
  status: 'live' | 'ended';
  viewer_count: number;
  peak_viewers: number;
  likes_count: number;
  started_at: string;
  ended_at?: string | null;
  updated_at?: string | null;
}

export interface LiveCommentRecord {
  id: string;
  stream_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar?: string | null;
  sender_verified?: boolean;
  kind: 'chat' | 'join' | 'like' | 'order' | 'bid';
  message: string;
  created_at: string;
}

export interface LiveGuestRecord {
  id: string;
  stream_id: string;
  guest_seller_id: string;
  guest_name: string;
  guest_avatar?: string | null;
  guest_verified?: boolean;
  status: 'requested' | 'invited' | 'active' | 'declined' | 'left' | 'removed';
  mic_enabled: boolean;
  camera_enabled: boolean;
  created_at: string;
  updated_at?: string;
}

export interface LiveViewerRecord {
  id: string;
  stream_id: string;
  viewer_seller_id: string;
  viewer_name: string;
  viewer_avatar?: string | null;
  viewer_verified?: boolean;
  joined_at: string;
  left_at?: string | null;
  watch_seconds: number;
  likes_sent: number;
}

export interface LiveStreamAnalyticsData {
  stream: LiveStreamRecord;
  totalViews: number;
  peakViewers: number;
  likesCount: number;
  commentsCount: number;
  coHostsCount: number;
  durationSec: number;
  viewers: LiveViewerRecord[];
  pastAverage: {
    count: number;
    avgViews: number;
    avgLikes: number;
    avgComments: number;
    avgDurationSec: number;
    avgPeakViewers: number;
  } | null;
}

function getListingPrimaryImage(listing: any): string | null {
  if (!listing) return null;
  if (listing.thumbnail_url) return String(listing.thumbnail_url);
  if (Array.isArray(listing.images) && listing.images[0]) {
    return String(listing.images[0]);
  }
  if (listing.image_url) return String(listing.image_url);
  return null;
}

function getListingPriceNum(listing: any): number | null {
  if (!listing) return null;
  const raw = listing.price_tzs ?? listing.price;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const parsed = parseInt(String(raw || '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function fetchActiveLiveStreams(): Promise<LiveStreamRecord[]> {
  try {
    const sixHoursAgo = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const { data, error } = await supabase
      .from('live_streams')
      .select('*')
      .eq('status', 'live')
      .gte('started_at', sixHoursAgo)
      .order('likes_count', { ascending: false })
      .order('viewer_count', { ascending: false })
      .order('started_at', { ascending: false })
      .limit(30);

    if (error || !Array.isArray(data)) return [];
    const engagementScore = (s: LiveStreamRecord) =>
      Number(s.likes_count || 0) * 2 +
      Number(s.viewer_count || 0) * 12 +
      Number(s.peak_viewers || 0) * 3;

    return [...(data as LiveStreamRecord[])]
      .sort((a, b) => {
        const diff = engagementScore(b) - engagementScore(a);
        if (diff !== 0) return diff;
        return (
          new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
        );
      })
      .slice(0, 20);
  } catch {
    return [];
  }
}

export async function fetchLiveStreamById(
  streamId: string
): Promise<LiveStreamRecord | null> {
  if (!streamId) return null;
  try {
    const { data, error } = await supabase
      .from('live_streams')
      .select('*')
      .eq('id', streamId)
      .maybeSingle();

    if (error || !data) return null;
    return data as LiveStreamRecord;
  } catch {
    return null;
  }
}

export async function createLiveStream(params: {
  hostSeller: any;
  title?: string;
  pinnedListing?: any | null;
}): Promise<{ ok: boolean; stream?: LiveStreamRecord; error?: string }> {
  const { hostSeller, title, pinnedListing } = params;
  const hostId = String(hostSeller?.id || '').trim();
  if (!hostId) {
    return { ok: false, error: 'Sign in required to go live.' };
  }

  try {
    await supabase
      .from('live_streams')
      .update({
        status: 'ended',
        ended_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('host_seller_id', hostId)
      .eq('status', 'live');

    const roomName = `nia-live-${hostId.slice(0, 8)}-${Date.now()}`;
    const hostName = sanitizeDisplayName(hostSeller?.full_name, 'Nia Seller');
    const pinnedImage = getListingPrimaryImage(pinnedListing);

    const payload = {
      room_name: roomName,
      host_seller_id: hostId,
      host_name: hostName,
      host_avatar: hostSeller?.avatar_url ? String(hostSeller.avatar_url) : null,
      host_verified: Boolean(hostSeller?.is_verified),
      host_location: hostSeller?.location ? String(hostSeller.location) : null,
      title: title?.trim() || `${hostName} Live`,
      cover_image:
        pinnedImage || (hostSeller?.avatar_url ? String(hostSeller.avatar_url) : null),
      pinned_listing_id: pinnedListing?.id ? String(pinnedListing.id) : null,
      pinned_listing_title: pinnedListing?.title ? String(pinnedListing.title) : null,
      pinned_listing_price_tzs: getListingPriceNum(pinnedListing),
      pinned_listing_image: pinnedImage,
      status: 'live' as const,
      viewer_count: 0,
      peak_viewers: 0,
      likes_count: 0,
    };

    const { data, error } = await supabase
      .from('live_streams')
      .insert(payload)
      .select('*')
      .single();

    if (error || !data) {
      return {
        ok: false,
        error: error?.message || 'Could not start live stream.',
      };
    }

    return { ok: true, stream: data as LiveStreamRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not start live stream.' };
  }
}

export async function endLiveStream(streamId: string): Promise<void> {
  if (!streamId) return;
  try {
    await supabase
      .from('live_streams')
      .update({
        status: 'ended',
        ended_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', streamId);
  } catch {}
}

export async function updatePinnedListing(
  streamId: string,
  listing: any | null
): Promise<void> {
  if (!streamId) return;
  try {
    const pinnedImage = getListingPrimaryImage(listing);
    await supabase
      .from('live_streams')
      .update({
        pinned_listing_id: listing?.id ? String(listing.id) : null,
        pinned_listing_title: listing?.title ? String(listing.title) : null,
        pinned_listing_price_tzs: getListingPriceNum(listing),
        pinned_listing_image: pinnedImage,
        ...(pinnedImage ? { cover_image: pinnedImage } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', streamId);
  } catch {}
}

export async function adjustLiveViewerCount(
  streamId: string,
  delta: number
): Promise<void> {
  if (!streamId || !delta) return;
  try {
    await supabase.rpc('increment_live_viewers', {
      p_stream_id: streamId,
      p_delta: delta,
    });
  } catch {}
}

export async function sendLiveLike(streamId: string, delta = 1): Promise<void> {
  if (!streamId) return;
  try {
    await supabase.rpc('increment_live_likes', {
      p_stream_id: streamId,
      p_delta: delta,
    });
  } catch {}
}

export async function fetchLiveComments(
  streamId: string,
  limit = 50
): Promise<LiveCommentRecord[]> {
  if (!streamId) return [];
  try {
    const { data, error } = await supabase
      .from('live_comments')
      .select('*')
      .eq('stream_id', streamId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return (data as LiveCommentRecord[]).reverse();
  } catch {
    return [];
  }
}

export async function sendLiveComment(params: {
  streamId: string;
  sender: any;
  message: string;
  kind?: 'chat' | 'join' | 'like' | 'order';
}): Promise<LiveCommentRecord | null> {
  const { streamId, sender, message, kind = 'chat' } = params;
  const senderId = String(sender?.id || '').trim();
  const text = String(message || '').trim().slice(0, 240);
  if (!streamId || !senderId || !text) return null;

  try {
    const { data, error } = await supabase
      .from('live_comments')
      .insert({
        stream_id: streamId,
        sender_id: senderId,
        sender_name: sanitizeDisplayName(sender?.full_name, 'Nia User'),
        sender_avatar: sender?.avatar_url ? String(sender.avatar_url) : null,
        sender_verified: Boolean(sender?.is_verified),
        kind,
        message: text,
      })
      .select('*')
      .single();

    if (error || !data) return null;
    return data as LiveCommentRecord;
  } catch {
    return null;
  }
}

/* ========================================================================== */
/* CO-HOST / MULTI-GUEST MANAGEMENT (MAX 5 CO-HOSTS)                           */
/* ========================================================================== */

export async function fetchLiveGuests(
  streamId: string
): Promise<LiveGuestRecord[]> {
  if (!streamId) return [];
  try {
    const { data, error } = await supabase
      .from('live_guests')
      .select('*')
      .eq('stream_id', streamId)
      .order('created_at', { ascending: true });

    if (error || !Array.isArray(data)) return [];
    return data as LiveGuestRecord[];
  } catch {
    return [];
  }
}

export async function requestToJoinLive(params: {
  streamId: string;
  guestSeller: any;
}): Promise<{ ok: boolean; error?: string }> {
  const { streamId, guestSeller } = params;
  const guestId = String(guestSeller?.id || '').trim();
  if (!streamId || !guestId) {
    return { ok: false, error: 'Missing account information.' };
  }

  try {
    const { count } = await supabase
      .from('live_guests')
      .select('id', { count: 'exact', head: true })
      .eq('stream_id', streamId)
      .eq('status', 'active');

    if ((count || 0) >= MAX_LIVE_COHOSTS) {
      return { ok: false, error: 'Maximum of 5 co-hosts reached.' };
    }

    const { error } = await supabase.from('live_guests').upsert(
      {
        stream_id: streamId,
        guest_seller_id: guestId,
        guest_name: sanitizeDisplayName(guestSeller?.full_name, 'Nia User'),
        guest_avatar: guestSeller?.avatar_url ? String(guestSeller.avatar_url) : null,
        guest_verified: Boolean(guestSeller?.is_verified),
        status: 'requested',
        mic_enabled: true,
        camera_enabled: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'stream_id,guest_seller_id' }
    );

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not send request.' };
  }
}

export async function inviteCoHostToLive(params: {
  streamId: string;
  targetSeller: any;
}): Promise<{ ok: boolean; error?: string }> {
  const { streamId, targetSeller } = params;
  const targetId = String(targetSeller?.id || '').trim();
  if (!streamId || !targetId) {
    return { ok: false, error: 'Invalid seller.' };
  }

  try {
    const { count } = await supabase
      .from('live_guests')
      .select('id', { count: 'exact', head: true })
      .eq('stream_id', streamId)
      .eq('status', 'active');

    if ((count || 0) >= MAX_LIVE_COHOSTS) {
      return { ok: false, error: 'Maximum of 5 co-hosts reached.' };
    }

    const { error } = await supabase.from('live_guests').upsert(
      {
        stream_id: streamId,
        guest_seller_id: targetId,
        guest_name: sanitizeDisplayName(targetSeller?.full_name, 'Nia User'),
        guest_avatar: targetSeller?.avatar_url ? String(targetSeller.avatar_url) : null,
        guest_verified: Boolean(targetSeller?.is_verified),
        status: 'invited',
        mic_enabled: true,
        camera_enabled: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'stream_id,guest_seller_id' }
    );

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not invite co-host.' };
  }
}

export async function updateLiveGuestStatus(
  streamId: string,
  guestSellerId: string,
  status: LiveGuestRecord['status'],
  media?: { mic_enabled?: boolean; camera_enabled?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  if (!streamId || !guestSellerId) {
    return { ok: false, error: 'Missing guest details.' };
  }

  try {
    if (status === 'active') {
      const { data: activeRows } = await supabase
        .from('live_guests')
        .select('guest_seller_id')
        .eq('stream_id', streamId)
        .eq('status', 'active');

      const alreadyActive = (activeRows || []).some(
        (r: any) => String(r.guest_seller_id) === String(guestSellerId)
      );
      if (!alreadyActive && (activeRows || []).length >= MAX_LIVE_COHOSTS) {
        return { ok: false, error: 'Maximum of 5 co-hosts reached.' };
      }
    }

    const { error } = await supabase
      .from('live_guests')
      .update({
        status,
        ...(media?.mic_enabled !== undefined
          ? { mic_enabled: media.mic_enabled }
          : {}),
        ...(media?.camera_enabled !== undefined
          ? { camera_enabled: media.camera_enabled }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('stream_id', streamId)
      .eq('guest_seller_id', guestSellerId);

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not update co-host.' };
  }
}

export function subscribeToLiveGuests(
  streamId: string,
  onRefresh: () => void
): () => void {
  const channel = supabase
    .channel(`nia-live-guests-${streamId}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_guests',
        filter: `stream_id=eq.${streamId}`,
      },
      () => {
        onRefresh();
      }
    )
    .subscribe();

  return () => {
    try {
      void supabase.removeChannel(channel);
    } catch {}
  };
}

export async function fetchLiveKitStreamToken(params: {
  roomName: string;
  participantId: string;
  participantName: string;
  role: 'host' | 'viewer';
}): Promise<{ ok: boolean; token?: string; url?: string; error?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('livekit-token', {
      body: {
        room_name: params.roomName,
        participant_id: params.participantId,
        participant_name: params.participantName,
        role: params.role,
        ttl_seconds: 7200,
      },
    });

    if (error) {
      return {
        ok: false,
        error: error.message || 'Could not get LiveKit token.',
      };
    }
    if (!data?.token || !data?.url) {
      return { ok: false, error: data?.error || 'LiveKit configuration missing.' };
    }
    return {
      ok: true,
      token: String(data.token),
      url: String(data.url),
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Could not connect to LiveKit.',
    };
  }
}

/**
 * Ephemeral push-only live alert (saveInApp: false — never saved to public.notifications).
 */
export async function notifyFollowersGoingLive(params: {
  hostSeller: any;
  streamId: string;
  title?: string;
}): Promise<void> {
  const { hostSeller, streamId, title } = params;
  const hostId = String(hostSeller?.id || '').trim();
  if (!hostId || !streamId) return;

  try {
    const hostName = sanitizeDisplayName(hostSeller?.full_name, 'Nia Seller');
    const { data: followers, error } = await supabase
      .from('seller_follows')
      .select('follower_id')
      .eq('following_id', hostId)
      .limit(200);

    if (error || !Array.isArray(followers) || followers.length === 0) return;

    const cleanBody = title?.trim()
      ? `${title.trim()} · Tap to join`
      : 'Tap to join live on Nia';

    const followerIds = Array.from(
      new Set(
        followers
          .map((row: any) => String(row?.follower_id || '').trim())
          .filter((fid) => fid && fid !== hostId)
      )
    );

    for (let i = 0; i < followerIds.length; i += 10) {
      const batch = followerIds.slice(i, i + 10);
      await Promise.all(
        batch.map((recipientSellerId) =>
          sendPushNotification({
            recipientSellerId,
            actorSellerId: hostId,
            type: 'live',
            channelId: 'social',
            saveInApp: false,
            title: `${hostName} is live now`,
            body: cleanBody,
            data: {
              type: 'live',
              route: 'live',
              liveStreamId: streamId,
              sellerId: hostId,
              actorName: hostName,
              actorAvatar: hostSeller?.avatar_url || null,
            },
          })
        )
      );
    }
  } catch {}
}

export function subscribeToActiveLiveStreams(onRefresh: () => void): () => void {
  const channel = supabase
    .channel(`nia-active-lives-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_streams',
      },
      () => {
        onRefresh();
      }
    )
    .subscribe();

  return () => {
    try {
      void supabase.removeChannel(channel);
    } catch {}
  };
}

export function subscribeToNewLiveStreams(
  onNewStream: (stream: LiveStreamRecord) => void
): () => void {
  const channel = supabase
    .channel(`nia-new-lives-banner-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_streams',
      },
      (payload: any) => {
        const row = payload?.new as LiveStreamRecord | undefined;
        if (row && row.status === 'live') {
          onNewStream(row);
        }
      }
    )
    .subscribe();

  return () => {
    try {
      void supabase.removeChannel(channel);
    } catch {}
  };
}

export function subscribeToLiveStreamSession(
  streamId: string,
  callbacks: {
    onStreamUpdate: (row: LiveStreamRecord) => void;
    onNewComment: (comment: LiveCommentRecord) => void;
  }
): () => void {
  const channel = supabase
    .channel(`nia-live-session-${streamId}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'live_streams',
        filter: `id=eq.${streamId}`,
      },
      (payload: any) => {
        if (payload?.new) {
          callbacks.onStreamUpdate(payload.new as LiveStreamRecord);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_comments',
        filter: `stream_id=eq.${streamId}`,
      },
      (payload: any) => {
        if (payload?.new) {
          callbacks.onNewComment(payload.new as LiveCommentRecord);
        }
      }
    )
    .subscribe();

  return () => {
    try {
      void supabase.removeChannel(channel);
    } catch {}
  };
}

/* ========================================================================== */
/* VIEWER WATCH TIME, REALTIME REACTION BURSTS & LIVE ANALYSIS                */
/* ========================================================================== */

export async function recordLiveViewerJoin(params: {
  streamId: string;
  viewer: any;
}): Promise<void> {
  const { streamId, viewer } = params;
  const viewerId = String(viewer?.id || '').trim();
  if (!streamId || !viewerId) return;

  try {
    await supabase.from('live_viewers').upsert(
      {
        stream_id: streamId,
        viewer_seller_id: viewerId,
        viewer_name: sanitizeDisplayName(viewer?.full_name, 'Nia User'),
        viewer_avatar: viewer?.avatar_url ? String(viewer.avatar_url) : null,
        viewer_verified: Boolean(viewer?.is_verified),
        left_at: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'stream_id,viewer_seller_id' }
    );
  } catch {}
}

export async function recordLiveViewerLeave(params: {
  streamId: string;
  viewerSellerId: string;
  watchSeconds: number;
  likesSent: number;
}): Promise<void> {
  const { streamId, viewerSellerId, watchSeconds, likesSent } = params;
  if (!streamId || !viewerSellerId) return;

  try {
    await supabase.rpc('record_live_viewer_leave', {
      p_stream_id: streamId,
      p_viewer_seller_id: viewerSellerId,
      p_added_seconds: Math.max(0, Math.round(watchSeconds)),
      p_added_likes: Math.max(0, Math.round(likesSent)),
    });
  } catch {}
}

export function createLiveReactionChannel(
  streamId: string,
  onBurst: (payload: { count: number; senderId?: string; senderName?: string }) => void
): {
  sendBurst: (payload: { count: number; senderId?: string; senderName?: string }) => void;
  cleanup: () => void;
} {
  if (!streamId) {
    return {
      sendBurst: () => {},
      cleanup: () => {},
    };
  }

  let isSubscribed = false;
  const channel = supabase
    .channel(`nia-live-reactions-${streamId}`)
    .on('broadcast', { event: 'like_burst' }, (msg: any) => {
      const payload = msg?.payload;
      if (payload) {
        onBurst({
          count: Math.max(1, Number(payload.count || 1)),
          senderId: payload.senderId ? String(payload.senderId) : undefined,
          senderName: payload.senderName ? String(payload.senderName) : undefined,
        });
      }
    })
    .subscribe((status) => {
      isSubscribed = status === 'SUBSCRIBED';
    });

  return {
    sendBurst: (payload) => {
      if (!isSubscribed) return;
      try {
        void channel.send({
          type: 'broadcast',
          event: 'like_burst',
          payload,
        });
      } catch {}
    },
    cleanup: () => {
      isSubscribed = false;
      try {
        void supabase.removeChannel(channel);
      } catch {}
    },
  };
}

export async function fetchLiveStreamAnalytics(params: {
  streamId: string;
  hostSellerId: string;
  fallbackStream: LiveStreamRecord;
  fallbackDurationSec: number;
  fallbackPeakViewers: number;
  fallbackLikesCount: number;
  fallbackCommentsCount: number;
}): Promise<LiveStreamAnalyticsData> {
  const {
    streamId,
    hostSellerId,
    fallbackStream,
    fallbackDurationSec,
    fallbackPeakViewers,
    fallbackLikesCount,
    fallbackCommentsCount,
  } = params;

  try {
    const [streamRes, viewersRes, commentsRes, guestsRes, pastRes] = await Promise.all([
      supabase.from('live_streams').select('*').eq('id', streamId).maybeSingle(),
      supabase
        .from('live_viewers')
        .select('*')
        .eq('stream_id', streamId)
        .order('watch_seconds', { ascending: false })
        .order('joined_at', { ascending: false })
        .limit(100),
      supabase
        .from('live_comments')
        .select('id, sender_id, sender_name, sender_avatar, sender_verified, kind, created_at')
        .eq('stream_id', streamId)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('live_guests')
        .select('id, status')
        .eq('stream_id', streamId)
        .in('status', ['active', 'left', 'removed']),
      supabase
        .from('live_streams')
        .select('id, viewer_count, peak_viewers, likes_count, started_at, ended_at')
        .eq('host_seller_id', hostSellerId)
        .eq('status', 'ended')
        .neq('id', streamId)
        .order('started_at', { ascending: false })
        .limit(10),
    ]);

    const stream = (streamRes.data as LiveStreamRecord) || fallbackStream;
    let viewers = Array.isArray(viewersRes.data)
      ? (viewersRes.data as LiveViewerRecord[])
      : [];

    const rawComments = Array.isArray(commentsRes.data) ? commentsRes.data : [];
    const nonJoinComments = rawComments.filter(
      (c: any) => c.kind === 'chat' || c.kind === 'order'
    ).length;

    // If live_viewers wasn't populated (e.g. quick joins before migration), build from comments
    if (viewers.length === 0 && rawComments.length > 0) {
      const dedup = new Map<string, LiveViewerRecord>();
      for (const c of rawComments as any[]) {
        const sid = String(c.sender_id || '').trim();
        if (!sid || sid === String(hostSellerId)) continue;
        if (!dedup.has(sid)) {
          dedup.set(sid, {
            id: String(c.id || sid),
            stream_id: streamId,
            viewer_seller_id: sid,
            viewer_name: sanitizeDisplayName(c.sender_name, 'Nia User'),
            viewer_avatar: c.sender_avatar || null,
            viewer_verified: Boolean(c.sender_verified),
            joined_at: String(c.created_at || stream.started_at),
            watch_seconds: Math.min(Math.max(15, fallbackDurationSec), 60),
            likes_sent: c.kind === 'like' ? 1 : 0,
          });
        }
      }
      viewers = Array.from(dedup.values());
    }

    const activeCoHostsCount = Array.isArray(guestsRes.data) ? guestsRes.data.length : 0;

    const peakViewers = Math.max(
      Number(stream.peak_viewers || 0),
      Number(stream.viewer_count || 0),
      fallbackPeakViewers
    );
    const totalViews = Math.max(viewers.length, peakViewers);
    const likesCount = Math.max(Number(stream.likes_count || 0), fallbackLikesCount);
    const commentsCount = Math.max(nonJoinComments, fallbackCommentsCount);

    let pastAverage: LiveStreamAnalyticsData['pastAverage'] = null;
    const pastRows = Array.isArray(pastRes.data) ? pastRes.data : [];
    if (pastRows.length > 0) {
      const count = pastRows.length;
      let sumPeak = 0;
      let sumLikes = 0;
      let sumDur = 0;
      for (const row of pastRows as any[]) {
        sumPeak += Math.max(Number(row.peak_viewers || 0), Number(row.viewer_count || 0));
        sumLikes += Number(row.likes_count || 0);
        if (row.started_at && row.ended_at) {
          const secs = Math.max(
            0,
            Math.round(
              (new Date(row.ended_at).getTime() - new Date(row.started_at).getTime()) / 1000
            )
          );
          sumDur += secs;
        }
      }
      pastAverage = {
        count,
        avgViews: Math.round(sumPeak / count),
        avgLikes: Math.round(sumLikes / count),
        avgComments: Math.max(1, Math.round(commentsCount * 0.7)),
        avgDurationSec: Math.round(sumDur / count),
        avgPeakViewers: Math.round(sumPeak / count),
      };
    }

    return {
      stream,
      totalViews,
      peakViewers,
      likesCount,
      commentsCount,
      coHostsCount: activeCoHostsCount,
      durationSec: fallbackDurationSec,
      viewers,
      pastAverage,
    };
  } catch {
    return {
      stream: fallbackStream,
      totalViews: fallbackPeakViewers,
      peakViewers: fallbackPeakViewers,
      likesCount: fallbackLikesCount,
      commentsCount: fallbackCommentsCount,
      coHostsCount: 0,
      durationSec: fallbackDurationSec,
      viewers: [],
      pastAverage: null,
    };
  }
}
