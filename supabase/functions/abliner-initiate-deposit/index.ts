// Supabase Edge Function: abliner-initiate-deposit
// Securely initiates an HMAC-SHA256 signed Mobile Money USSD push via Abliner API
// and records a pending order in public.payment_orders.
//
// Required Supabase Secrets:
//   ABLINER_API_KEY        (tsl_live_...)
//   ABLINER_WEBHOOK_SECRET (whsec_...)
// Automatically injected by Supabase:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TZS_PER_COIN = 10;
const MIN_RECHARGE_TZS = 5000;
const ABLINER_DEPOSITS_URL = 'https://abliner.net/api/v1/deposits';

function normalizeTanzaniaPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('255') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `255${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    return `255${digits}`;
  }
  return null;
}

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

function generateReference(): string {
  const rand = new Uint8Array(4);
  crypto.getRandomValues(rand);
  const hex = Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `NIA-${Date.now()}-${hex}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const ablinerApiKey = Deno.env.get('ABLINER_API_KEY')?.trim();
    const ablinerWebhookSecret = Deno.env.get('ABLINER_WEBHOOK_SECRET')?.trim();
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

    if (!ablinerApiKey || !ablinerWebhookSecret) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Payment gateway credentials are not configured on the server.',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Supabase environment not configured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const sellerId = String(body?.sellerId || '').trim();
    const provider = String(body?.provider || 'Mobile Money').trim();
    const amountTzs = Math.floor(Number(body?.amountTzs || 0));
    const normalizedPhone = normalizeTanzaniaPhone(body?.phone || '');

    if (!sellerId) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing sellerId.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!Number.isFinite(amountTzs) || amountTzs < MIN_RECHARGE_TZS) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: `Minimum recharge amount is ${MIN_RECHARGE_TZS.toLocaleString('en-US')} TZS.`,
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!normalizedPhone) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Please enter a valid Tanzanian mobile money number (e.g. 0712 345 678).',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const coinsToCredit = Math.floor(amountTzs / TZS_PER_COIN);
    if (coinsToCredit <= 0) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid coin calculation.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Confirm seller exists
    const { data: seller, error: sellerErr } = await supabaseAdmin
      .from('sellers')
      .select('id')
      .eq('id', sellerId)
      .maybeSingle();

    if (sellerErr || !seller) {
      return new Response(JSON.stringify({ ok: false, error: 'Seller account not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const reference = generateReference();
    const callbackUrl = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/abliner-webhook`;

    // Create pending payment order BEFORE calling Abliner
    const { data: order, error: insertErr } = await supabaseAdmin
      .from('payment_orders')
      .insert({
        seller_id: sellerId,
        reference,
        provider,
        phone: normalizedPhone,
        amount_tzs: amountTzs,
        coins_to_credit: coinsToCredit,
        status: 'pending',
      })
      .select('id, reference, status')
      .single();

    if (insertErr || !order) {
      return new Response(
        JSON.stringify({ ok: false, error: insertErr?.message || 'Could not create payment order.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Build & HMAC-SHA256 sign the Abliner deposit request
    const ablinerBody = JSON.stringify({
      amount: amountTzs,
      method: 'mobile',
      currency: 'TZS',
      phone: normalizedPhone,
      reference,
      callback_url: callbackUrl,
    });

    const ts = Math.floor(Date.now() / 1000).toString();
    const signature = await computeHmacSha256Hex(ablinerWebhookSecret, `${ts}.${ablinerBody}`);

    const ablinerResp = await fetch(ABLINER_DEPOSITS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ablinerApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': reference,
        'x-abliner-timestamp': ts,
        'x-abliner-signature': signature,
      },
      body: ablinerBody,
    });

    const ablinerText = await ablinerResp.text();
    let ablinerJson: Record<string, any> = {};
    try {
      ablinerJson = JSON.parse(ablinerText);
    } catch {
      ablinerJson = { raw: ablinerText };
    }

    if (!ablinerResp.ok) {
      const reason =
        ablinerJson?.message ||
        ablinerJson?.error ||
        `Mobile money request failed (HTTP ${ablinerResp.status})`;

      await supabaseAdmin
        .from('payment_orders')
        .update({
          status: 'failed',
          failure_reason: String(reason),
          raw_response: ablinerJson,
        })
        .eq('id', order.id);

      return new Response(
        JSON.stringify({ ok: false, error: String(reason), orderId: order.id, reference }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const ablinerTxId =
      ablinerJson?.transaction_id ||
      ablinerJson?.id ||
      ablinerJson?.data?.transaction_id ||
      ablinerJson?.data?.id ||
      null;

    await supabaseAdmin
      .from('payment_orders')
      .update({
        abliner_transaction_id: ablinerTxId ? String(ablinerTxId) : null,
        raw_response: ablinerJson,
      })
      .eq('id', order.id);

    return new Response(
      JSON.stringify({
        ok: true,
        orderId: order.id,
        reference,
        amountTzs,
        coinsToCredit,
        phone: normalizedPhone,
        provider,
        status: 'pending',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Unexpected payment error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
