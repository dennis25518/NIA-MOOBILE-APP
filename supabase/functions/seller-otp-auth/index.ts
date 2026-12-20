// Supabase Edge Function: seller-otp-auth
// Securely handles NextSMS OTP dispatch, verification, and Supabase Auth session creation
// without exposing SUPABASE_SERVICE_ROLE_KEY or NEXTSMS_API_TOKEN in the mobile client.
//
// Required Supabase Secrets:
//   NEXTSMS_API_TOKEN
// Optional Supabase Secrets:
//   NEXTSMS_SENDER_ID (defaults to "NIA RAILS")
//   PLAY_REVIEW_PHONE (optional Google Play reviewer test phone, e.g. "+255700000001")
//   PLAY_REVIEW_OTP   (optional fixed 6-digit OTP for Play Store review)
// Automatically injected by Supabase:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   SUPABASE_ANON_KEY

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

function normalizePhoneNumber(raw: string, countryCode = '+255'): { clean: string; formatted: string } {
  let digits = String(raw || '').replace(/\D/g, '');
  const prefixDigits = String(countryCode || '+255').replace(/\D/g, '');

  if (digits.startsWith('0')) {
    digits = prefixDigits + digits.slice(1);
  } else if (!digits.startsWith(prefixDigits)) {
    digits = prefixDigits + digits;
  }

  return {
    clean: digits,
    formatted: '+' + digits,
  };
}

function generateSecureOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function computeStableSellerAuthSecret(secretKey: string, cleanPhone: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretKey.trim()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`nia_seller_auth_${cleanPhone}`));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `Nia#${hex.slice(0, 32)}!9`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim() || serviceRoleKey;
    const nextSmsToken = Deno.env.get('NEXTSMS_API_TOKEN')?.trim();
    const nextSmsSenderId = Deno.env.get('NEXTSMS_SENDER_ID')?.trim() || 'NIA RAILS';
    const reviewDemoPhoneRaw = Deno.env.get('PLAY_REVIEW_PHONE')?.trim() || '';
    const reviewDemoOtp = Deno.env.get('PLAY_REVIEW_OTP')?.trim() || '';
    const reviewDemoPhoneClean = reviewDemoPhoneRaw
      ? normalizePhoneNumber(reviewDemoPhoneRaw, '+255').clean
      : '';

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return jsonResponse({ success: false, error: 'Supabase server environment is not configured.' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json();
    const action = String(body?.action || '').trim();
    const phoneInput = String(body?.phone || '').trim();
    const countryCode = String(body?.countryCode || '+255').trim();
    const { clean: cleanPhone, formatted: formattedPhone } = normalizePhoneNumber(phoneInput, countryCode);

    if (!cleanPhone || cleanPhone.length < 9) {
      return jsonResponse({ success: false, error: 'Please enter a valid mobile number.' }, 400);
    }

    const isReviewDemoPhone = Boolean(
      reviewDemoPhoneClean && reviewDemoOtp && cleanPhone === reviewDemoPhoneClean
    );

    if (action === 'send') {
      if (isReviewDemoPhone) {
        return jsonResponse({ success: true });
      }

      if (!nextSmsToken) {
        return jsonResponse({ success: false, error: 'SMS gateway is not configured on the server.' }, 500);
      }

      // Rate limit OTP dispatches per phone number (45s cooldown + max 5 SMS per hour)
      const nowMs = Date.now();
      const { data: existingOtpRow } = await supabaseAdmin
        .from('app_settings')
        .select('value')
        .eq('key', `otp_${cleanPhone}`)
        .maybeSingle();

      let nextSendCount = 1;
      let nextWindowStart = nowMs;

      if (existingOtpRow?.value) {
        try {
          const prev = JSON.parse(existingOtpRow.value) as {
            lastSentAt?: number;
            sendCount?: number;
            windowStart?: number;
          };
          const prevLastSent = Number(prev.lastSentAt || 0);
          const prevWindowStart = Number(prev.windowStart || prevLastSent || nowMs);
          const prevCount = Number(prev.sendCount || 1);

          if (prevLastSent && nowMs - prevLastSent < 45 * 1000) {
            const waitSec = Math.ceil((45 * 1000 - (nowMs - prevLastSent)) / 1000);
            return jsonResponse(
              {
                success: false,
                error: `Please wait ${waitSec}s before requesting another verification code.`,
              },
              429
            );
          }

          if (nowMs - prevWindowStart < 60 * 60 * 1000) {
            if (prevCount >= 5) {
              return jsonResponse(
                {
                  success: false,
                  error: 'Too many OTP requests for this number. Please try again in an hour.',
                },
                429
              );
            }
            nextSendCount = prevCount + 1;
            nextWindowStart = prevWindowStart;
          }
        } catch {
          // Malformed previous OTP JSON; reset window safely
        }
      }

      const otp = generateSecureOtp();
      const expiresAt = nowMs + 10 * 60 * 1000;

      const { error: storeErr } = await supabaseAdmin.from('app_settings').upsert({
        key: `otp_${cleanPhone}`,
        value: JSON.stringify({
          otp,
          userId: cleanPhone,
          attempts: 0,
          expiresAt,
          lastSentAt: nowMs,
          sendCount: nextSendCount,
          windowStart: nextWindowStart,
        }),
        description: `Active mobile OTP for ${formattedPhone}`,
        updated_at: new Date().toISOString(),
      });

      if (storeErr) {
        return jsonResponse({ success: false, error: 'Database error storing OTP code' }, 500);
      }

      try {
        const smsRes = await fetch('https://messaging-service.co.tz/api/sms/v2/text/single', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${nextSmsToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            from: nextSmsSenderId,
            to: cleanPhone,
            text: `Namba yako ya uthibitisho ya NIA ni ${otp}, usitoe namba hii kwa mtu mwengine yoyote`,
            reference: `nia-${Date.now().toString(36)}`,
          }),
        });

        if (!smsRes.ok) {
          const smsErr = await smsRes.text().catch(() => '');
          console.warn('[seller-otp-auth] NextSMS non-OK:', smsRes.status, smsErr);
        }
      } catch (smsErr) {
        console.warn('[seller-otp-auth] NextSMS dispatch error:', smsErr);
      }

      return jsonResponse({ success: true });
    }

    if (action === 'verify') {
      const enteredOtp = String(body?.otp || '').trim();
      if (!enteredOtp) {
        return jsonResponse({ success: false, error: 'Please enter the verification code.' }, 400);
      }

      if (isReviewDemoPhone) {
        if (enteredOtp !== reviewDemoOtp) {
          return jsonResponse({ success: false, error: 'Invalid verification code.' }, 400);
        }
      } else {
        const { data: setting, error: fetchErr } = await supabaseAdmin
          .from('app_settings')
          .select('value')
          .eq('key', `otp_${cleanPhone}`)
          .maybeSingle();

        if (fetchErr || !setting?.value) {
          return jsonResponse(
            { success: false, error: 'No active verification code found. Please request a new code.' },
            400
          );
        }

        let stored: { otp: string; userId: string; attempts?: number; expiresAt: number };
        try {
          stored = JSON.parse(setting.value);
        } catch {
          return jsonResponse(
            { success: false, error: 'Malformed verification data. Please request a new code.' },
            400
          );
        }

        if (Date.now() > stored.expiresAt) {
          await supabaseAdmin.from('app_settings').delete().eq('key', `otp_${cleanPhone}`);
          return jsonResponse(
            { success: false, error: 'Verification code has expired. Please request a new one.' },
            400
          );
        }

        const attempts = (stored.attempts || 0) + 1;
        if (attempts > 5) {
          await supabaseAdmin.from('app_settings').delete().eq('key', `otp_${cleanPhone}`);
          return jsonResponse(
            { success: false, error: 'Too many incorrect attempts. Please request a new code.' },
            429
          );
        }

        if (stored.otp !== enteredOtp) {
          await supabaseAdmin
            .from('app_settings')
            .update({
              value: JSON.stringify({ ...stored, attempts }),
              updated_at: new Date().toISOString(),
            })
            .eq('key', `otp_${cleanPhone}`);

          const remaining = 5 - attempts;
          return jsonResponse(
            {
              success: false,
              error: `Invalid verification code. ${
                remaining > 0 ? `${remaining} attempt(s) remaining.` : 'Please request a new code.'
              }`,
            },
            400
          );
        }

        // Consume OTP
        await supabaseAdmin.from('app_settings').delete().eq('key', `otp_${cleanPhone}`);
      }

      const sessionSecret = await computeStableSellerAuthSecret(serviceRoleKey, cleanPhone);

      const { data: sellerRow } = await supabaseAdmin
        .from('sellers')
        .select('id, full_name')
        .or(`phone.eq.${formattedPhone},phone.eq.${cleanPhone}`)
        .maybeSingle();

      let authUserId = sellerRow?.id;

      if (!authUserId) {
        const { data: userRes } = await supabaseAdmin.auth.admin.listUsers();
        const existingUser = userRes?.users?.find(
          (u) => u.phone === formattedPhone || u.phone === cleanPhone
        );
        if (existingUser) {
          authUserId = existingUser.id;
          await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
            password: sessionSecret,
          });
        } else {
          const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
            phone: formattedPhone,
            password: sessionSecret,
            phone_confirm: true,
            user_metadata: { auth_version: 2 },
          });
          if (created?.user) {
            authUserId = created.user.id;
          } else if (createErr) {
            console.warn('[seller-otp-auth] Create user note:', createErr.message);
          }
        }
      } else {
        await supabaseAdmin.auth.admin
          .updateUserById(authUserId, { password: sessionSecret })
          .catch(() => {});
      }

      // Sign in on a fresh auth client so we return a real user JWT session to the app
      const supabaseAuthClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      let { data: authSession, error: signInErr } = await supabaseAuthClient.auth.signInWithPassword({
        phone: formattedPhone,
        password: sessionSecret,
      });

      if (signInErr && authUserId) {
        await supabaseAdmin.auth.admin.updateUserById(authUserId, { password: sessionSecret });
        const retry = await supabaseAuthClient.auth.signInWithPassword({
          phone: formattedPhone,
          password: sessionSecret,
        });
        authSession = retry.data;
        signInErr = retry.error;
      }

      if (signInErr || !authSession?.session) {
        return jsonResponse(
          { success: false, error: signInErr?.message || 'Failed to create authenticated session.' },
          500
        );
      }

      let resolvedSeller: any = null;
      if (authUserId) {
        const { data: s } = await supabaseAdmin
          .from('sellers')
          .select('*')
          .eq('id', authUserId)
          .maybeSingle();
        resolvedSeller = s;
      }

      if (!resolvedSeller) {
        const { data: s } = await supabaseAdmin
          .from('sellers')
          .select('*')
          .or(`phone.eq.${formattedPhone},phone.eq.${cleanPhone}`)
          .maybeSingle();
        resolvedSeller = s;
      }

      const finalUserId = authUserId || resolvedSeller?.id || authSession.user?.id;
      if (isReviewDemoPhone && !resolvedSeller && finalUserId) {
        const { data: demoSeller, error: demoUpsertErr } = await supabaseAdmin
          .from('sellers')
          .upsert({
            id: finalUserId,
            phone: formattedPhone,
            full_name: 'Nia Reviewer',
            location: 'Dar es Salaam, Tanzania',
            onboarding_completed: true,
            is_verified: false,
            rating_score: 0.0,
            reviews_count: 0,
            plan_tier: 'free',
            price_per_post_tzs: 3000,
            price_per_boost_tzs: 10000,
            updated_at: new Date().toISOString(),
          })
          .select('*')
          .single();
        if (!demoUpsertErr && demoSeller) {
          resolvedSeller = demoSeller;
        }
      }

      return jsonResponse({
        success: true,
        seller: resolvedSeller,
        phone: formattedPhone,
        userId: finalUserId,
        session: {
          access_token: authSession.session.access_token,
          refresh_token: authSession.session.refresh_token,
        },
      });
    }

    return jsonResponse({ success: false, error: 'Unsupported action.' }, 400);
  } catch (err: any) {
    console.warn('[seller-otp-auth] exception:', err);
    return jsonResponse({ success: false, error: err?.message || 'Authentication request failed.' }, 500);
  }
});
