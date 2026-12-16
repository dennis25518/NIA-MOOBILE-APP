// Supabase Edge Function: abliner-webhook
// Receives asynchronous Mobile Money USSD completion callbacks from Abliner,
// verifies HMAC-SHA256 signature using ABLINER_WEBHOOK_SECRET, and atomically
// credits the seller's wallet via public.credit_wallet_from_payment.
//
// Deploy with --no-verify-jwt so Abliner's server can POST directly to:
//   https://<project-ref>.supabase.co/functions/v1/abliner-webhook

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase().replace(/^sha256=/, '');
  const cleanB = b.trim().toLowerCase().replace(/^sha256=/, '');
  if (cleanA.length !== cleanB.length || cleanA.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < cleanA.length; i++) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const webhookSecret = Deno.env.get('ABLINER_WEBHOOK_SECRET')?.trim();
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

    if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Server configuration missing' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const rawBody = await req.text();

    // Verify Abliner HMAC-SHA256 webhook signature
    const incomingSig =
      req.headers.get('x-webhook-signature') ||
      req.headers.get('x-abliner-signature') ||
      '';
    const incomingTs =
      req.headers.get('x-webhook-timestamp') ||
      req.headers.get('x-abliner-timestamp') ||
      '';

    if (!incomingSig) {
      return new Response(JSON.stringify({ error: 'Missing webhook signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const expectedWithTs = incomingTs
      ? await computeHmacSha256Hex(webhookSecret, `${incomingTs}.${rawBody}`)
      : '';
    const expectedBodyOnly = await computeHmacSha256Hex(webhookSecret, rawBody);

    const isValid =
      (expectedWithTs && timingSafeEqualHex(incomingSig, expectedWithTs)) ||
      timingSafeEqualHex(incomingSig, expectedBodyOnly);

    if (!isValid) {
      return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const payload = JSON.parse(rawBody);
    const dataNode = payload?.data && typeof payload.data === 'object' ? payload.data : payload;

    const reference = String(
      dataNode?.reference || payload?.reference || dataNode?.external_reference || ''
    ).trim();
    const ablinerTxId = String(
      dataNode?.transaction_id || payload?.transaction_id || dataNode?.id || payload?.id || ''
    ).trim();
    const rawStatus = String(
      dataNode?.status || payload?.status || payload?.event || ''
    )
      .trim()
      .toUpperCase();

    if (!reference) {
      // Acknowledge cleanly if test ping without reference
      return new Response(JSON.stringify({ received: true, ignored: 'no_reference' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const isSuccess = [
      'SUCCESS',
      'SUCCESSFUL',
      'COMPLETED',
      'PAID',
      'DEPOSIT.COMPLETED',
      'DEPOSIT.SUCCESS',
    ].includes(rawStatus);

    const isFailed = [
      'FAILED',
      'CANCELLED',
      'CANCELED',
      'EXPIRED',
      'REJECTED',
      'DEPOSIT.FAILED',
    ].includes(rawStatus);

    if (isSuccess) {
      const { data: rpcResult, error: rpcErr } = await supabaseAdmin.rpc(
        'credit_wallet_from_payment',
        {
          p_reference: reference,
          p_abliner_tx_id: ablinerTxId || null,
          p_raw_payload: payload,
        }
      );

      if (rpcErr) {
        console.error('credit_wallet_from_payment error:', rpcErr);
        return new Response(JSON.stringify({ error: rpcErr.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // Send Wallet Top-Up push notification & save in-app notification (best-effort)
      try {
        const { data: orderRow } = await supabaseAdmin
          .from('payment_orders')
          .select('seller_id, coins_amount, amount_tzs')
          .eq('reference', reference)
          .maybeSingle();

        const targetSellerId = orderRow?.seller_id ? String(orderRow.seller_id) : '';
        const creditedCoins = Number(orderRow?.coins_amount || (rpcResult as any)?.coins_added || 0);
        if (targetSellerId) {
          const coinsText =
            creditedCoins > 0
              ? `${creditedCoins.toLocaleString()} Nia Coins`
              : 'Nia Coins';
          await fetch(`${supabaseUrl}/functions/v1/send-push-notification`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              recipient_seller_id: targetSellerId,
              allow_self: true,
              type: 'wallet',
              channel_id: 'wallet_v2',
              sound: 'nia_notif.wav',
              title: 'Nia Coins Added',
              body: `New ${coinsText} added to your wallet.`,
              data: {
                type: 'wallet',
                route: 'wallet',
                reference,
                coinsAmount: creditedCoins > 0 ? creditedCoins : null,
              },
            }),
          }).catch(() => {});
        }
      } catch {}

      return new Response(JSON.stringify({ received: true, result: rpcResult }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (isFailed) {
      const reason = String(
        dataNode?.message || payload?.message || dataNode?.reason || `Payment ${rawStatus.toLowerCase()}`
      );
      await supabaseAdmin
        .from('payment_orders')
        .update({
          status: rawStatus === 'EXPIRED' ? 'expired' : 'failed',
          failure_reason: reason,
          abliner_transaction_id: ablinerTxId || null,
          raw_response: payload,
        })
        .eq('reference', reference)
        .eq('status', 'pending');

      return new Response(JSON.stringify({ received: true, status: 'failed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ received: true, status: rawStatus }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('abliner-webhook error:', err);
    return new Response(JSON.stringify({ error: err?.message || 'Webhook error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
