import { supabase } from '../core/supabase';
import { sendPushNotification } from '../notifications/pushService';
import { sanitizeDisplayName } from '../core/textNormalize';
import { SellerProfile } from '../../types/marketplace';

export type VoiceCallStatus =
  | 'ringing'
  | 'accepted'
  | 'declined'
  | 'missed'
  | 'ended';

export interface VoiceCallRecord {
  id: string;
  room_name: string;
  caller_id: string;
  caller_name?: string | null;
  caller_avatar?: string | null;
  caller_phone?: string | null;
  callee_id: string;
  callee_name?: string | null;
  callee_avatar?: string | null;
  callee_phone?: string | null;
  callee_verified?: boolean;
  listing_id?: string | null;
  listing_title?: string | null;
  listing_price_tzs?: number | null;
  listing_image?: string | null;
  status: VoiceCallStatus;
  started_at: string;
  answered_at?: string | null;
  ended_at?: string | null;
  duration_seconds?: number;
  updated_at?: string;
}

export interface LiveKitTokenResponse {
  token: string;
  url: string;
  roomName: string;
  identity: string;
}

const parsePriceNum = (raw: any): number | null => {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  const parsed = parseInt(String(raw ?? '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export const fetchLiveKitToken = async (params: {
  roomName: string;
  participantId: string;
  participantName: string;
}): Promise<LiveKitTokenResponse> => {
  const { data, error } = await supabase.functions.invoke('livekit-token', {
    body: {
      room_name: params.roomName,
      participant_id: params.participantId,
      participant_name: params.participantName,
    },
  });

  if (error) {
    throw new Error(error.message || 'Could not obtain LiveKit room token');
  }
  if (!data?.token || !data?.url) {
    throw new Error(data?.error || 'LiveKit token response missing token or url');
  }

  return data as LiveKitTokenResponse;
};

export const createVoiceCall = async (params: {
  caller: SellerProfile;
  callee: any;
  listing?: any;
}): Promise<VoiceCallRecord> => {
  const { caller, callee, listing } = params;
  const calleeId = String(callee?.id || listing?.seller_id || '').trim();
  if (!calleeId) {
    throw new Error('Missing seller account ID for in-app call.');
  }

  const roomName = `nia_call_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  const listingImage =
    listing?.thumbnail_url ||
    (Array.isArray(listing?.images) && listing.images[0]
      ? listing.images[0]
      : listing?.image_url) ||
    null;

  const listingPrice = parsePriceNum(listing?.price_tzs ?? listing?.price);

  const insertPayload = {
    room_name: roomName,
    caller_id: String(caller.id),
    caller_name: sanitizeDisplayName(caller.full_name, 'NIA Buyer'),
    caller_avatar: caller.avatar_url || null,
    caller_phone: caller.phone || caller.whatsapp_phone || null,
    callee_id: calleeId,
    callee_name: sanitizeDisplayName(callee?.full_name, 'Nia Seller'),
    callee_avatar: callee?.avatar_url || null,
    callee_phone: callee?.phone || callee?.whatsapp_phone || null,
    callee_verified: Boolean(callee?.is_verified),
    listing_id: listing?.id ? String(listing.id) : null,
    listing_title: listing?.title ? String(listing.title) : null,
    listing_price_tzs: listingPrice,
    listing_image: listingImage,
    status: 'ringing' as VoiceCallStatus,
  };

  const { data, error } = await supabase
    .from('voice_calls')
    .insert([insertPayload])
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(
      error?.message ||
        'Could not start in-app call. Make sure voice_calls migration is applied.'
    );
  }

  if (listing?.id) {
    void supabase
      .from('listings')
      .update({ calls_count: (listing.calls_count || 0) + 1 })
      .eq('id', listing.id);
  }

  // Wake callee via push notification if app is backgrounded
  const callerLabel = sanitizeDisplayName(caller.full_name, 'Someone');
  const aboutText = listing?.title ? ` about "${listing.title}"` : '';
  void sendPushNotification({
    recipientSellerId: calleeId,
    actorSellerId: String(caller.id),
    type: 'call',
    channelId: 'calls',
    sound: 'incoming_ring.wav',
    saveInApp: false,
    title: `Incoming NIA Call`,
    body: `${callerLabel} is calling you on NIA${aboutText}.`,
    data: {
      route: 'notifications',
      callId: String(data.id),
      listingId: listing?.id ? String(listing.id) : undefined,
      listingTitle: listing?.title || null,
      listingImage,
      actorName: callerLabel,
      actorAvatar: caller.avatar_url || null,
      actorPhone: caller.phone || caller.whatsapp_phone || null,
    },
  });

  return data as VoiceCallRecord;
};

export const updateVoiceCallStatus = async (
  callId: string,
  status: VoiceCallStatus,
  extra?: {
    answered_at?: string;
    ended_at?: string;
    duration_seconds?: number;
  }
): Promise<void> => {
  try {
    await supabase
      .from('voice_calls')
      .update({
        status,
        updated_at: new Date().toISOString(),
        ...extra,
      })
      .eq('id', callId);
  } catch (err) {
    console.warn('[VoiceCallService] status update error:', err);
  }
};

export const sendMissedCallNotification = async (
  call: VoiceCallRecord
): Promise<void> => {
  if (!call?.callee_id) return;
  const callerLabel = sanitizeDisplayName(call.caller_name, 'A buyer');
  const aboutPart = call.listing_title
    ? ` about "${call.listing_title}"`
    : '';
  try {
    await sendPushNotification({
      recipientSellerId: String(call.callee_id),
      actorSellerId: String(call.caller_id),
      type: 'call',
      channelId: 'calls',
      sound: 'nia_notif.wav',
      saveInApp: true,
      title: 'Missed NIA Call',
      body: `You missed a free NIA call from ${callerLabel}${aboutPart}.`,
      data: {
        route: 'notifications',
        callId: String(call.id),
        listingId: call.listing_id ? String(call.listing_id) : undefined,
        listingTitle: call.listing_title || null,
        listingImage: call.listing_image || null,
        actorName: callerLabel,
        actorAvatar: call.caller_avatar || null,
        actorPhone: call.caller_phone || null,
      },
    });
  } catch {}
};

export const subscribeToIncomingCalls = (
  sellerId: string,
  onIncoming: (call: VoiceCallRecord) => void
) => {
  const channel = supabase
    .channel(`voice_calls_incoming_${sellerId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'voice_calls',
        filter: `callee_id=eq.${sellerId}`,
      },
      (payload) => {
        const row = payload?.new as VoiceCallRecord | undefined;
        if (!row || row.status !== 'ringing') return;
        const startedAtMs = new Date(row.started_at).getTime();
        if (Number.isFinite(startedAtMs) && Date.now() - startedAtMs > 60000) {
          return;
        }
        onIncoming(row);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
};

export const subscribeToCallUpdates = (
  callId: string,
  onUpdate: (call: VoiceCallRecord) => void
) => {
  const channel = supabase
    .channel(`voice_call_updates_${callId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'voice_calls',
        filter: `id=eq.${callId}`,
      },
      (payload) => {
        const row = payload?.new as VoiceCallRecord | undefined;
        if (row) onUpdate(row);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
};

export const fetchVoiceCallById = async (
  callId: string
): Promise<VoiceCallRecord | null> => {
  const cleanId = String(callId || '').trim();
  if (!cleanId) return null;
  try {
    const { data, error } = await supabase
      .from('voice_calls')
      .select('*')
      .eq('id', cleanId)
      .maybeSingle();
    if (error || !data) return null;
    return data as VoiceCallRecord;
  } catch {
    return null;
  }
};

export const fetchLatestActiveIncomingCall = async (
  calleeId: string
): Promise<VoiceCallRecord | null> => {
  const cleanId = String(calleeId || '').trim();
  if (!cleanId) return null;
  try {
    const cutoffIso = new Date(Date.now() - 50000).toISOString();
    const { data, error } = await supabase
      .from('voice_calls')
      .select('*')
      .eq('callee_id', cleanId)
      .eq('status', 'ringing')
      .gte('started_at', cutoffIso)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return data as VoiceCallRecord;
  } catch {
    return null;
  }
};
