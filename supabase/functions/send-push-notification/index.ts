// Supabase Edge Function: send-push-notification
// Records an in-app notification row and dispatches push notifications via Expo Push API (FCM v1 / APNs).
// Automatically purges DeviceNotRegistered tokens from public.user_push_tokens.
//
// Deploy:
//   supabase functions deploy send-push-notification --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[.+\]$/;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Server configuration missing' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const bodyJson = await req.json();
    const recipientSellerId = String(bodyJson?.recipient_seller_id || '').trim();
    const actorSellerId = bodyJson?.actor_seller_id ? String(bodyJson.actor_seller_id).trim() : null;
    const allowSelf = Boolean(bodyJson?.allow_self);
    const type = String(bodyJson?.type || 'system').trim();
    const title = String(bodyJson?.title || '').trim();
    const body = String(bodyJson?.body || '').trim();
    const data = bodyJson?.data && typeof bodyJson.data === 'object' ? bodyJson.data : {};
    const channelId = String(bodyJson?.channel_id || 'default').trim();
    const saveInApp = bodyJson?.save_in_app !== false;
    const requestedSound = bodyJson?.sound ? String(bodyJson.sound).trim() : '';
    const sound =
      requestedSound ||
      (type === 'call' && !saveInApp ? 'incoming_ring.wav' : 'nia_notif.wav');

    if (!recipientSellerId || !title || !body) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: recipient_seller_id, title, body' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Never spam users for their own actions unless explicitly requested (e.g., wallet/boost confirmation)
    if (!allowSelf && actorSellerId && actorSellerId === recipientSellerId) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'self' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Respect user blocks in both directions before recording or pushing
    if (!allowSelf && actorSellerId) {
      try {
        const { data: blockRows } = await supabaseAdmin
          .from('seller_blocks')
          .select('id')
          .or(
            `and(blocker_id.eq.${recipientSellerId},blocked_id.eq.${actorSellerId}),and(blocker_id.eq.${actorSellerId},blocked_id.eq.${recipientSellerId})`
          )
          .limit(1);

        if (Array.isArray(blockRows) && blockRows.length > 0) {
          return new Response(JSON.stringify({ sent: 0, skipped: 'blocked' }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      } catch (blockErr) {
        console.warn('seller_blocks lookup warning:', blockErr);
      }
    }

    // 1. Save persistent in-app notification row
    if (saveInApp) {
      try {
        await supabaseAdmin.from('notifications').insert({
          recipient_id: recipientSellerId,
          actor_id: actorSellerId,
          type,
          title,
          body,
          data: { ...data, type, recipientSellerId },
        });
      } catch (inAppErr) {
        console.warn('notifications insert warning:', inAppErr);
      }
    }

    // 2. Fetch active push tokens for recipient
    const { data: tokenRows, error: tokenErr } = await supabaseAdmin
      .from('user_push_tokens')
      .select('id, expo_push_token')
      .eq('seller_id', recipientSellerId);

    if (tokenErr) {
      console.error('user_push_tokens fetch error:', tokenErr);
      return new Response(JSON.stringify({ error: tokenErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const validTokens = Array.from(
      new Set(
        (tokenRows || [])
          .map((row: any) => String(row?.expo_push_token || '').trim())
          .filter((tok: string) => EXPO_TOKEN_REGEX.test(tok))
      )
    );

    if (validTokens.length === 0) {
      return new Response(JSON.stringify({ sent: 0, saved_in_app: saveInApp, reason: 'no_tokens' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
        data: { ...data, type, recipientSellerId },
      };
    });

    const deadTokens: string[] = [];
    let sentCount = 0;

    // Chunk up to 100 messages per Expo Push API call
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

    // 3. Auto-cleanup uninstalled/stale tokens
    if (deadTokens.length > 0) {
      try {
        await supabaseAdmin
          .from('user_push_tokens')
          .delete()
          .in('expo_push_token', deadTokens);
      } catch {}
    }

    return new Response(
      JSON.stringify({
        sent: sentCount,
        total_tokens: validTokens.length,
        cleaned_tokens: deadTokens.length,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err: any) {
    console.error('send-push-notification error:', err);
    return new Response(JSON.stringify({ error: err?.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
