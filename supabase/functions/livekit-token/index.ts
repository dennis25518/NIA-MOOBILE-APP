// Supabase Edge Function: livekit-token
// Mints short-lived HS256 LiveKit room tokens using LIVEKIT_API_KEY and
// LIVEKIT_API_SECRET stored in Supabase Secrets (never exposed to clients).
//
// Required Supabase Secrets:
//   LIVEKIT_URL
//   LIVEKIT_API_KEY
//   LIVEKIT_API_SECRET
//
// Deploy:
//   supabase functions deploy livekit-token --project-ref eoifowuzoskxbsjejqek --no-verify-jwt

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
      canPublish: role !== 'viewer',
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
    const livekitUrl = Deno.env.get('LIVEKIT_URL')?.trim();
    const apiKey = Deno.env.get('LIVEKIT_API_KEY')?.trim();
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')?.trim();

    if (!livekitUrl || !apiKey || !apiSecret) {
      return jsonResponse({ error: 'LiveKit server secrets not configured' }, 500);
    }

    const body = await req.json();
    const roomName = String(body?.room_name || '').trim();
    const participantId = String(body?.participant_id || '').trim();
    const participantName = String(body?.participant_name || participantId).trim().slice(0, 80);
    const role: 'host' | 'viewer' = body?.role === 'viewer' ? 'viewer' : 'host';
    const rawTtl = Number(body?.ttl_seconds);
    const ttlSeconds =
      Number.isFinite(rawTtl) && rawTtl >= 60 && rawTtl <= 7200
        ? Math.floor(rawTtl)
        : 3600;

    if (!roomName || !/^[a-zA-Z0-9._-]{3,128}$/.test(roomName)) {
      return jsonResponse({ error: 'Invalid or missing room_name' }, 400);
    }

    if (!participantId || participantId.length > 128) {
      return jsonResponse({ error: 'Invalid or missing participant_id' }, 400);
    }

    const token = await signLiveKitJwt({
      apiKey,
      apiSecret,
      roomName,
      participantId,
      participantName,
      ttlSeconds,
      role,
    });

    return jsonResponse({
      token,
      url: livekitUrl,
      roomName,
      identity: participantId,
      role,
    });
  } catch (err) {
    console.error('livekit-token error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to generate LiveKit token' },
      500
    );
  }
});
