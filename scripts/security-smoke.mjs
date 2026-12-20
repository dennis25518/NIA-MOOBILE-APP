/**
 * NIA Backend Security Regression Smoke Suite
 *
 * Verifies against your target Supabase project that anonymous / unauthenticated callers:
 *   1. Cannot read PII or private records (voice_calls, buyer_leads, notifications,
 *      user_push_tokens, app_settings, live_viewers, seller_blocks).
 *   2. Cannot insert into protected tables or call privileged RPCs as anon.
 *   3. Receive HTTP 401 from livekit-token and send-push-notification without a valid user JWT.
 *
 * Usage:
 *   EXPO_PUBLIC_SUPABASE_URL=... EXPO_PUBLIC_SUPABASE_ANON_KEY=... node scripts/security-smoke.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

function loadEnvFallback() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {}
}

loadEnvFallback();

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  ''
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY environment variables.'
  );
  process.exit(1);
}

const anonHeaders = {
  apikey: SUPABASE_ANON_KEY,
  'Content-Type': 'application/json',
};

let passed = 0;
let failed = 0;

function record(ok, name, detail = '') {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function checkAnonSelectBlocked(table) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=5`, {
    method: 'GET',
    headers: anonHeaders,
  });

  if (res.status === 401 || res.status === 403 || res.status === 404) {
    record(true, `anon SELECT blocked on ${table}`, `HTTP ${res.status}`);
    return;
  }

  if (res.ok) {
    const rows = await res.json().catch(() => null);
    if (Array.isArray(rows) && rows.length === 0) {
      record(true, `anon SELECT returns 0 rows on ${table}`);
      return;
    }
    record(
      false,
      `anon SELECT exposed rows on ${table}`,
      `received ${Array.isArray(rows) ? rows.length : '?'} row(s)`
    );
    return;
  }

  record(false, `anon SELECT unexpected status on ${table}`, `HTTP ${res.status}`);
}

async function checkAnonInsertBlocked(table, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...anonHeaders, Prefer: 'return=minimal' },
    body: JSON.stringify(payload),
  });

  const blocked = res.status === 401 || res.status === 403 || res.status === 404;
  record(
    blocked,
    `anon INSERT rejected on ${table}`,
    `HTTP ${res.status}`
  );
}

async function checkAnonRpcBlocked(rpcName, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: anonHeaders,
    body: JSON.stringify(payload),
  });

  const blocked = res.status === 401 || res.status === 403 || res.status === 404;
  record(blocked, `anon RPC blocked on ${rpcName}`, `HTTP ${res.status}`);
}

async function checkEdgeRequiresAuth(fnName, payload) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: anonHeaders,
    body: JSON.stringify(payload),
  });

  record(
    res.status === 401,
    `edge function ${fnName} requires user JWT`,
    `HTTP ${res.status}`
  );
}

async function main() {
  console.log(`Running NIA backend security checks against ${SUPABASE_URL}...\n`);

  for (const table of [
    'voice_calls',
    'buyer_leads',
    'notifications',
    'user_push_tokens',
    'app_settings',
    'live_viewers',
    'seller_blocks',
    'payment_orders',
    'wallet_transactions',
    'content_reports',
  ]) {
    await checkAnonSelectBlocked(table);
  }

  await checkAnonInsertBlocked('voice_calls', {
    room_name: `nia_call_sec_probe_${Date.now()}`,
    caller_id: '00000000-0000-0000-0000-000000000001',
    callee_id: '00000000-0000-0000-0000-000000000002',
    status: 'ringing',
  });

  await checkAnonInsertBlocked('live_streams', {
    room_name: `nia-live-sec-probe-${Date.now()}`,
    host_seller_id: '00000000-0000-0000-0000-000000000001',
    status: 'live',
  });

  await checkAnonInsertBlocked('notifications', {
    recipient_id: '00000000-0000-0000-0000-000000000001',
    type: 'system',
    title: 'Security probe',
    body: 'Should fail',
  });

  await checkAnonRpcBlocked('register_push_token', {
    p_seller_id: '00000000-0000-0000-0000-000000000001',
    p_token: 'ExponentPushToken[probe]',
  });

  await checkAnonRpcBlocked('touch_seller_presence', {
    p_seller_id: '00000000-0000-0000-0000-000000000001',
  });

  await checkEdgeRequiresAuth('livekit-token', {
    room_name: 'nia-live-probe-room',
    participant_id: '00000000-0000-0000-0000-000000000001',
    role: 'host',
  });

  await checkEdgeRequiresAuth('send-push-notification', {
    recipient_seller_id: '00000000-0000-0000-0000-000000000001',
    type: 'order',
    title: 'Probe',
    body: 'Probe',
  });

  console.log(`\nSecurity smoke summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Security smoke script failed:', err);
  process.exit(1);
});
