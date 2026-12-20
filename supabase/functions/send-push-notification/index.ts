// Supabase Edge Function: send-push-notification
// Records an in-app notification row and dispatches push notifications via Expo Push API (FCM v1 / APNs).
// Automatically purges DeviceNotRegistered tokens from public.user_push_tokens.
//
// Security:
//   - Requires a valid Supabase Auth Bearer JWT.
//   - Enforces actor_seller_id === verified auth.uid().
//   - Restricts notification types to user-triggered social/commerce events backed
//     by real database relationships (calls, orders, reviews, follows, active live, new posts).
//   - Blocks client forgery of system/wallet/boost/verification notifications.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[.+\]$/;
const ALLOWED_USER_NOTIFICATION_TYPES = new Set([
  'call',
  'live',
  'new_post',
  'follower',
  'order',
  'review',
]);

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function authorizeNotificationAction(params: {
  supabaseAdmin: ReturnType<typeof createClient>;
  actorId: string;
  recipientId: string;
  type: string;
  data: Record<string, any>;
}): Promise<{ ok: boolean; error?: string; forceEphemeral?: boolean }> {
  const { supabaseAdmin, actorId, recipientId, type, data } = params;

  if (!ALLOWED_USER_NOTIFICATION_TYPES.has(type)) {
    return { ok: false, error: 'Forbidden: notification type cannot be triggered from client' };
  }

  if (actorId === recipientId) {
    return { ok: false, error: 'Forbidden: cannot send self-targeted user notifications' };
  }

  if (type === 'call') {
    const callId = data?.callId ? String(data.callId).trim() : null;
    let query = supabaseAdmin
      .from('voice_calls')
      .select('id, caller_id, callee_id')
      .or(
        `and(caller_id.eq.${actorId},callee_id.eq.${recipientId}),and(caller_id.eq.${recipientId},callee_id.eq.${actorId})`
      )
      .limit(1);

    if (callId) {
      query = query.eq('id', callId);
    }
    const { data: callRows } = await query;
    if (!Array.isArray(callRows) || callRows.length === 0) {
      return { ok: false, error: 'Forbidden: matching voice call session not found' };
    }
    return { ok: true };
  }

  if (type === 'live') {
    const streamId = data?.liveStreamId ? String(data.liveStreamId).trim() : null;
    if (!streamId) {
      return { ok: false, error: 'Forbidden: missing liveStreamId' };
    }

    const [{ data: streamRow }, { data: followRow }] = await Promise.all([
      supabaseAdmin
        .from('live_streams')
        .select('id')
        .eq('id', streamId)
        .eq('host_seller_id', actorId)
        .eq('status', 'live')
        .maybeSingle(),
      supabaseAdmin
        .from('seller_follows')
        .select('id')
        .eq('follower_id', recipientId)
        .eq('following_id', actorId)
        .maybeSingle(),
    ]);

    if (!streamRow || !followRow) {
      return { ok: false, error: 'Forbidden: not authorized to notify this user of live stream' };
    }
    return { ok: true, forceEphemeral: true };
  }

  if (type === 'new_post') {
    const listingId = data?.listingId ? String(data.listingId).trim() : null;
    if (!listingId) {
      return { ok: false, error: 'Forbidden: missing listingId' };
    }

    const [{ data: listingRow }, { data: followRow }] = await Promise.all([
      supabaseAdmin
        .from('listings')
        .select('id')
        .eq('id', listingId)
        .eq('seller_id', actorId)
        .maybeSingle(),
      supabaseAdmin
        .from('seller_follows')
        .select('id')
        .eq('follower_id', recipientId)
        .eq('following_id', actorId)
        .maybeSingle(),
    ]);

    if (!listingRow || !followRow) {
      return { ok: false, error: 'Forbidden: not authorized to notify this user of listing' };
    }
    return { ok: true, forceEphemeral: true };
  }

  if (type === 'follower') {
    const { data: followRow } = await supabaseAdmin
      .from('seller_follows')
      .select('id')
      .eq('follower_id', actorId)
      .eq('following_id', recipientId)
      .maybeSingle();

    if (!followRow) {
      return { ok: false, error: 'Forbidden: follow relationship not found' };
    }
    return { ok: true };
  }

  if (type === 'order') {
    const orderId = data?.orderId ? String(data.orderId).trim() : null;
    let query = supabaseAdmin
      .from('buyer_leads')
      .select('id')
      .or(
        `and(buyer_id.eq.${actorId},seller_id.eq.${recipientId}),and(seller_id.eq.${actorId},buyer_id.eq.${recipientId})`
      )
      .limit(1);

    if (orderId) {
      query = query.eq('id', orderId);
    }
    const { data: orderRows } = await query;
    if (!Array.isArray(orderRows) || orderRows.length === 0) {
      return { ok: false, error: 'Forbidden: matching order not found' };
    }
    return { ok: true };
  }

  if (type === 'review') {
    const reviewId = data?.reviewId ? String(data.reviewId).trim() : null;
    let query = supabaseAdmin
      .from('seller_reviews')
      .select('id')
      .eq('seller_id', recipientId)
      .limit(1);

    if (reviewId) {
      query = query.eq('id', reviewId);
    }
    const { data: reviewRows } = await query;
    if (!Array.isArray(reviewRows) || reviewRows.length === 0) {
      return { ok: false, error: 'Forbidden: matching review not found' };
    }
    return { ok: true };
  }

  return { ok: false, error: 'Forbidden' };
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

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration missing' }, 500);
    }

    // 1. Authenticate caller JWT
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

    const actorSellerId = String(userData.user.id).trim();

    const bodyJson = await req.json();
    const recipientSellerId = String(bodyJson?.recipient_seller_id || '').trim();
    const claimedActorId = bodyJson?.actor_seller_id ? String(bodyJson.actor_seller_id).trim() : null;
    const type = String(bodyJson?.type || '').trim();
    const title = String(bodyJson?.title || '').trim().slice(0, 120);
    const body = String(bodyJson?.body || '').trim().slice(0, 300);
    const data = bodyJson?.data && typeof bodyJson.data === 'object' ? bodyJson.data : {};
    const channelId = String(bodyJson?.channel_id || 'default').trim().slice(0, 40);
    const requestedSound = bodyJson?.sound ? String(bodyJson.sound).trim() : '';

    if (claimedActorId && claimedActorId !== actorSellerId) {
      return jsonResponse({ error: 'Forbidden: actor identity mismatch' }, 403);
    }

    if (!recipientSellerId || !title || !body || !type) {
      return jsonResponse(
        { error: 'Missing required fields: recipient_seller_id, type, title, body' },
        400
      );
    }

    if (actorSellerId === recipientSellerId) {
      return jsonResponse({ sent: 0, skipped: 'self' }, 200);
    }

    // 2. Verify relationship / event exists before sending push or writing notification
    const authz = await authorizeNotificationAction({
      supabaseAdmin,
      actorId: actorSellerId,
      recipientId: recipientSellerId,
      type,
      data,
    });

    if (!authz.ok) {
      return jsonResponse({ error: authz.error || 'Forbidden' }, 403);
    }

    const saveInApp = authz.forceEphemeral ? false : bodyJson?.save_in_app !== false;
    const sound =
      requestedSound === 'incoming_ring.wav' || requestedSound === 'nia_notif.wav'
        ? requestedSound
        : type === 'call' && !saveInApp
        ? 'incoming_ring.wav'
        : 'nia_notif.wav';

    // Respect user blocks in both directions before recording or pushing
    try {
      const { data: blockRows } = await supabaseAdmin
        .from('seller_blocks')
        .select('id')
        .or(
          `and(blocker_id.eq.${recipientSellerId},blocked_id.eq.${actorSellerId}),and(blocker_id.eq.${actorSellerId},blocked_id.eq.${recipientSellerId})`
        )
        .limit(1);

      if (Array.isArray(blockRows) && blockRows.length > 0) {
        return jsonResponse({ sent: 0, skipped: 'blocked' }, 200);
      }
    } catch (blockErr) {
      console.warn('seller_blocks lookup warning:', blockErr);
    }

    // 3. Save persistent in-app notification row
    if (saveInApp) {
      try {
        await supabaseAdmin.from('notifications').insert({
          recipient_id: recipientSellerId,
          actor_id: actorSellerId,
          type,
          title,
          body,
          data: { ...data, type, sellerId: actorSellerId, recipientSellerId },
        });
      } catch (inAppErr) {
        console.warn('notifications insert warning:', inAppErr);
      }
    }

    // 4. Fetch active push tokens for recipient
    const { data: tokenRows, error: tokenErr } = await supabaseAdmin
      .from('user_push_tokens')
      .select('id, expo_push_token')
      .eq('seller_id', recipientSellerId);

    if (tokenErr) {
      console.error('user_push_tokens fetch error:', tokenErr);
      return jsonResponse({ error: tokenErr.message }, 500);
    }

    const validTokens = Array.from(
      new Set(
        (tokenRows || [])
          .map((row: any) => String(row?.expo_push_token || '').trim())
          .filter((tok: string) => EXPO_TOKEN_REGEX.test(tok))
      )
    );

    if (validTokens.length === 0) {
      return jsonResponse({ sent: 0, saved_in_app: saveInApp, reason: 'no_tokens' }, 200);
    }

    // Detect tokens shared by multiple accounts on the same device so push titles identify the target account
    const tokenAccountMap = new Map<string, Set<string>>();
    try {
      const { data: sharedRows } = await supabaseAdmin
        .from('user_push_tokens')
        .select('expo_push_token, seller_id')
        .in('expo_push_token', validTokens);

      for (const row of sharedRows || []) {
        const tok = String((row as any)?.expo_push_token || '').trim();
        const sid = String((row as any)?.seller_id || '').trim();
        if (!tok || !sid) continue;
        let set = tokenAccountMap.get(tok);
        if (!set) {
          set = new Set<string>();
          tokenAccountMap.set(tok, set);
        }
        set.add(sid);
      }
    } catch {}

    const hasSharedToken = validTokens.some(
      (tok) => (tokenAccountMap.get(tok)?.size || 0) > 1
    );

    let recipientName = '';
    if (hasSharedToken) {
      try {
        const { data: sellerRow } = await supabaseAdmin
          .from('sellers')
          .select('full_name')
          .eq('id', recipientSellerId)
          .maybeSingle();
        recipientName = String(sellerRow?.full_name || '').trim();
      } catch {}
    }

    const messages = validTokens.map((to) => {
      const isSharedDevice = (tokenAccountMap.get(to)?.size || 0) > 1;
      const shouldPrefix =
        isSharedDevice &&
        recipientName.length > 0 &&
        !title.toLowerCase().includes(recipientName.toLowerCase());
      return {
        to,
        sound,
        priority: 'high',
        channelId,
        title: shouldPrefix ? `[${recipientName}] ${title}` : title,
        body,
        data: { ...data, type, sellerId: actorSellerId, recipientSellerId },
      };
    });

    const deadTokens: string[] = [];
    let sentCount = 0;

    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const expoRes = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(chunk),
      });

      if (expoRes.ok) {
        const expoJson = await expoRes.json();
        const tickets = Array.isArray(expoJson?.data) ? expoJson.data : [];
        tickets.forEach((ticket: any, idx: number) => {
          if (ticket?.status === 'ok') {
            sentCount++;
          } else if (ticket?.details?.error === 'DeviceNotRegistered') {
            deadTokens.push(chunk[idx]?.to);
          }
        });
      }
    }

    if (deadTokens.length > 0) {
      try {
        await supabaseAdmin
          .from('user_push_tokens')
          .delete()
          .in('expo_push_token', deadTokens);
      } catch {}
    }

    return jsonResponse({
      sent: sentCount,
      total_tokens: validTokens.length,
      cleaned_tokens: deadTokens.length,
    });
  } catch (err: any) {
    console.error('send-push-notification error:', err);
    return jsonResponse({ error: err?.message || 'Internal error' }, 500);
  }
});
