// Supabase Edge Function: delete-account
// Permanently deletes the currently authenticated user's profile, marketplace data,
// and Supabase Auth user using their verified Bearer JWT.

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

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(
        { success: false, error: 'Supabase server environment is not configured.' },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ success: false, error: 'Unauthorized: missing session token.' }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      return jsonResponse({ success: false, error: 'Unauthorized: invalid or expired session.' }, 401);
    }

    const userId = userData.user.id;

    const safeDelete = async (table: string, column: string, value: string) => {
      try {
        const { error } = await supabaseAdmin.from(table).delete().eq(column, value);
        if (error) {
          console.warn(`[delete-account] skipped ${table}.${column}:`, error.message);
        }
      } catch (err: any) {
        console.warn(`[delete-account] exception ${table}.${column}:`, err?.message);
      }
    };

    // Clean up user-owned records across marketplace tables cleanly
    const cleanupTargets: Array<[string, string]> = [
      ['device_push_tokens', 'seller_id'],
      ['device_push_tokens', 'user_id'],
      ['push_tokens', 'seller_id'],
      ['push_tokens', 'user_id'],
      ['live_stream_comments', 'sender_seller_id'],
      ['live_stream_guests', 'guest_seller_id'],
      ['live_viewers', 'viewer_seller_id'],
      ['live_streams', 'host_seller_id'],
      ['stories', 'seller_id'],
      ['listings', 'seller_id'],
      ['follows', 'follower_id'],
      ['follows', 'following_id'],
      ['blocked_sellers', 'blocker_id'],
      ['blocked_sellers', 'blocked_id'],
      ['notifications', 'user_id'],
      ['notifications', 'seller_id'],
      ['notifications', 'actor_id'],
      ['buyer_leads', 'seller_id'],
      ['buyer_leads', 'buyer_id'],
      ['seller_reviews', 'seller_id'],
      ['seller_reviews', 'reviewer_id'],
      ['sellers', 'id'],
    ];

    for (const [table, column] of cleanupTargets) {
      await safeDelete(table, column, userId);
    }

    const { error: deleteAuthErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteAuthErr) {
      return jsonResponse(
        { success: false, error: deleteAuthErr.message || 'Could not remove authentication record.' },
        500
      );
    }

    return jsonResponse({ success: true });
  } catch (err: any) {
    console.warn('[delete-account] exception:', err);
    return jsonResponse(
      { success: false, error: err?.message || 'Failed to delete account.' },
      500
    );
  }
});
