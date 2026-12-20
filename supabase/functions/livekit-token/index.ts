// Supabase Edge Function: livekit-token
// Mints short-lived HS256 LiveKit room tokens using LIVEKIT_API_KEY and
// LIVEKIT_API_SECRET stored in Supabase Secrets (never exposed to clients).
//
// Security:
//   - Requires a valid Supabase Auth Bearer JWT.
//   - Derives participant identity strictly from verified auth.uid().
//   - Defaults role to 'viewer' (canPublish: false).
//   - Grants publish rights ('host') ONLY when caller is a verified participant
//     in voice_calls, host of an active live_streams room, or an active co-host
//     in live_guests.
//
// Required Supabase Secrets:
//   LIVEKIT_URL
//   LIVEKIT_API_KEY
//   LIVEKIT_API_SECRET
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signLiveKitJwt(params: {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  participantId: string;
  participantName: string;
  ttlSeconds: number;
  role: 'host' | 'viewer';
}): Promise<string> {
  const { apiKey, apiSecret, roomName, participantId, participantName, ttlSeconds, role } = params;
  const now = Math.floor(Date.now() / 1000);

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: apiKey,
    sub: participantId,
    name: participantName || participantId,
    iat: now,
    nbf: now,
    exp: now + ttlSeconds,
    video: {
      roomJoin: true,
      room: roomName,
      canPublish: role === 'host',
      canSubscribe: true,
      canPublishData: true,
    },
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(signingInput));
  const encodedSignature = base64UrlEncode(new Uint8Array(signature));
  return `${signingInput}.${encodedSignature}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
    const livekitUrl = Deno.env.get('LIVEKIT_URL')?.trim();
    const apiKey = Deno.env.get('LIVEKIT_API_KEY')?.trim();
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')?.trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Supabase server environment not configured' }, 500);
    }
    if (!livekitUrl || !apiKey || !apiSecret) {
      return jsonResponse({ error: 'LiveKit server secrets not configured' }, 500);
    }

    // 1. Verify authenticated caller via Supabase Auth JWT
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearerToken) {
      return jsonResponse({ error: 'Unauthorized: missing session token' }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(bearerToken);
    if (userErr || !userData?.user?.id) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired session' }, 401);
    }

    const verifiedUserId = String(userData.user.id).trim();

    const body = await req.json();
    const roomName = String(body?.room_name || '').trim();
    const requestedParticipantId = String(body?.participant_id || '').trim();
    const requestedName = String(body?.participant_name || '').trim().slice(0, 80);
    // Security default: always default to least-privilege 'viewer'
    const requestedRole: 'host' | 'viewer' = body?.role === 'host' ? 'host' : 'viewer';
    const rawTtl = Number(body?.ttl_seconds);
    const ttlSeconds =
      Number.isFinite(rawTtl) && rawTtl >= 60 && rawTtl <= 7200
        ? Math.floor(rawTtl)
        : 3600;

    if (!roomName || !/^[a-zA-Z0-9._-]{3,128}$/.test(roomName)) {
      return jsonResponse({ error: 'Invalid or missing room_name' }, 400);
    }

    if (requestedParticipantId && requestedParticipantId !== verifiedUserId) {
      return jsonResponse({ error: 'Forbidden: participant identity mismatch' }, 403);
    }

    // 2. Authorize room access & publish capability strictly against database state
    let effectiveRole: 'host' | 'viewer' = 'viewer';

    if (roomName.startsWith('nia_call_')) {
      const { data: callRow, error: callErr } = await supabaseAdmin
        .from('voice_calls')
        .select('id, caller_id, callee_id, status')
        .eq('room_name', roomName)
        .maybeSingle();

      if (callErr || !callRow) {
        return jsonResponse({ error: 'Call session not found' }, 404);
      }

      const isCallParticipant =
        String(callRow.caller_id) === verifiedUserId ||
        String(callRow.callee_id) === verifiedUserId;

      if (!isCallParticipant) {
        return jsonResponse({ error: 'Forbidden: not a participant in this call' }, 403);
      }

      if (callRow.status !== 'ringing' && callRow.status !== 'accepted') {
        return jsonResponse({ error: 'Call session is no longer active' }, 403);
      }

      effectiveRole = 'host';
    } else if (roomName.startsWith('nia-live-')) {
      const { data: streamRow, error: streamErr } = await supabaseAdmin
        .from('live_streams')
        .select('id, host_seller_id, status')
        .eq('room_name', roomName)
        .maybeSingle();

      if (streamErr || !streamRow) {
        return jsonResponse({ error: 'Live stream not found' }, 404);
      }

      if (streamRow.status !== 'live') {
        return jsonResponse({ error: 'Live stream has ended' }, 403);
      }

      const isStreamHost = String(streamRow.host_seller_id) === verifiedUserId;

      if (requestedRole === 'host') {
        if (isStreamHost) {
          effectiveRole = 'host';
        } else {
          const { data: guestRow } = await supabaseAdmin
            .from('live_guests')
            .select('id, status')
            .eq('stream_id', streamRow.id)
            .eq('guest_seller_id', verifiedUserId)
            .eq('status', 'active')
            .maybeSingle();

          if (!guestRow) {
            return jsonResponse(
              { error: 'Forbidden: host or accepted co-host permission required' },
              403
            );
          }
          effectiveRole = 'host';
        }
      } else {
        effectiveRole = 'viewer';
      }
    } else {
      return jsonResponse({ error: 'Forbidden: unrecognized room namespace' }, 403);
    }

    let participantName = requestedName;
    if (!participantName) {
      const { data: sellerRow } = await supabaseAdmin
        .from('sellers')
        .select('full_name')
        .eq('id', verifiedUserId)
        .maybeSingle();
      participantName = String(sellerRow?.full_name || 'Nia User').trim().slice(0, 80);
    }

    const token = await signLiveKitJwt({
      apiKey,
      apiSecret,
      roomName,
      participantId: verifiedUserId,
      participantName,
      ttlSeconds,
      role: effectiveRole,
    });

    return jsonResponse({
      token,
      url: livekitUrl,
      roomName,
      identity: verifiedUserId,
      role: effectiveRole,
    });
  } catch (err) {
    console.error('livekit-token error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to generate LiveKit token' },
      500
    );
  }
});
