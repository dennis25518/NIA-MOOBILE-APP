// Supabase Edge Function: r2-presign-upload
// Generates a short-lived AWS SigV4 presigned PUT URL for direct mobile uploads
// to Cloudflare R2 (nia-videos bucket) without exposing R2 keys in the app.
//
// Required Supabase Secrets:
//   R2_ACCOUNT_ID
//   R2_ACCESS_KEY_ID
//   R2_SECRET_ACCESS_KEY
//   R2_BUCKET_NAME
//   R2_PUBLIC_URL
// Automatically injected by Supabase:
//   SUPABASE_URL
//   SUPABASE_ANON_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ALLOWED_FOLDERS = new Set(['stories', 'videos', 'thumbnails', 'listings', 'avatars']);
const ALLOWED_CONTENT_TYPES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/png': 'png',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, data: string): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const rawKey = typeof key === 'string' ? enc.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, enc.encode(data));
}

async function sha256Hex(data: string): Promise<string> {
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(data));
  return toHex(hash);
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

async function createPresignedPutUrl(params: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  objectKey: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const { accountId, accessKeyId, secretAccessKey, bucket, objectKey, expiresInSeconds = 300 } = params;

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
  const amzDate = `${dateStamp}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const encodedPath = '/' + [bucket, ...objectKey.split('/')].map(encodeRfc3986).join('/');

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresInSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
  ];

  queryParams.sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalQuery = queryParams.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');
  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    'PUT',
    encodedPath,
    canonicalQuery,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  return `https://${host}${encodedPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
    const accountId = Deno.env.get('R2_ACCOUNT_ID')?.trim();
    const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID')?.trim();
    const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY')?.trim();
    const bucket = Deno.env.get('R2_BUCKET_NAME')?.trim();
    const publicBaseUrl = Deno.env.get('R2_PUBLIC_URL')?.trim()?.replace(/\/+$/, '');

    if (!supabaseUrl || !anonKey) {
      return jsonResponse({ ok: false, error: 'Supabase environment not configured.' }, 500);
    }

    if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl) {
      return jsonResponse(
        { ok: false, error: 'Cloudflare R2 storage secrets are not configured on the server.' },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return jsonResponse({ ok: false, error: 'Unauthorized: missing auth token.' }, 401);
    }

    const supabaseClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const {
      data: { user },
      error: userErr,
    } = await supabaseClient.auth.getUser(jwt);

    if (userErr || !user) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid or expired session.' }, 401);
    }

    const body = await req.json();
    const folder = String(body?.folder || '').trim().toLowerCase();
    const contentType = String(body?.contentType || '').trim().toLowerCase();
    const requestedExt = String(body?.fileExt || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

    if (!ALLOWED_FOLDERS.has(folder)) {
      return jsonResponse(
        { ok: false, error: 'Invalid folder. Must be stories, videos, thumbnails, listings, or avatars.' },
        400
      );
    }

    const defaultExt = ALLOWED_CONTENT_TYPES[contentType];
    if (!defaultExt) {
      return jsonResponse({ ok: false, error: `Unsupported contentType: ${contentType}` }, 400);
    }

    const safeExt = requestedExt && requestedExt.length <= 5 ? requestedExt : defaultExt;
    const rand = new Uint8Array(4);
    crypto.getRandomValues(rand);
    const objectKey = `${folder}/${user.id}/${Date.now()}-${toHex(rand)}.${safeExt}`;

    const uploadUrl = await createPresignedPutUrl({
      accountId,
      accessKeyId,
      secretAccessKey,
      bucket,
      objectKey,
      expiresInSeconds: 300,
    });

    return jsonResponse({
      ok: true,
      uploadUrl,
      publicUrl: `${publicBaseUrl}/${objectKey}`,
      key: objectKey,
      expiresIn: 300,
    });
  } catch (err: any) {
    console.warn('[r2-presign-upload] exception:', err);
    return jsonResponse({ ok: false, error: err?.message || 'Could not sign R2 upload URL.' }, 500);
  }
});
