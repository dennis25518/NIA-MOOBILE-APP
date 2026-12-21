// Supabase Edge Function: delete-account
// Permanently deletes the currently authenticated user's profile, listings,
// marketplace data, and Supabase Auth user (revoking all sessions/tokens)
// using their verified Bearer JWT. Runs cleanup in fast parallel phases so
// mobile clients never time out waiting for sequential deletes.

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
        { success: false, error: 'Server configuration error. Please try again later.' },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse(
        { success: false, error: 'Please sign in again before deleting your account.' },
        401
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      return jsonResponse(
        { success: false, error: 'Please sign in again before deleting your account.' },
        401
      );
    }

    const userId = userData.user.id;

    const safeDeleteEq = async (table: string, column: string, value: string) => {
      try {
        const { error } = await supabaseAdmin.from(table).delete().eq(column, value);
        if (error) {
          console.warn(`[delete-account] skipped ${table}.${column}:`, error.message);
        }
      } catch (err: any) {
        console.warn(`[delete-account] exception ${table}.${column}:`, err?.message);
      }
    };

    const safeDeleteIn = async (table: string, column: string, values: string[]) => {
      if (values.length === 0) return;
      try {
        const { error } = await supabaseAdmin.from(table).delete().in(column, values);
        if (error) {
          console.warn(`[delete-account] skipped ${table}.${column} IN:`, error.message);
        }
      } catch (err: any) {
        console.warn(`[delete-account] exception ${table}.${column} IN:`, err?.message);
      }
    };

    const safeNullifyEq = async (table: string, column: string, value: string) => {
      try {
        const { error } = await supabaseAdmin
          .from(table)
          .update({ [column]: null })
          .eq(column, value);
        if (error) {
          console.warn(`[delete-account] skipped nullify ${table}.${column}:`, error.message);
        }
      } catch (err: any) {
        console.warn(`[delete-account] exception nullify ${table}.${column}:`, err?.message);
      }
    };

    // Phase 1: Collect owned listing IDs and story IDs in parallel
    const [listingsLookup, storiesLookup] = await Promise.allSettled([
      supabaseAdmin.from('listings').select('id').eq('seller_id', userId),
      supabaseAdmin.from('stories').select('id').eq('seller_id', userId),
    ]);

    const listingIds: string[] =
      listingsLookup.status === 'fulfilled' && Array.isArray(listingsLookup.value.data)
        ? listingsLookup.value.data.map((row: any) => String(row.id)).filter(Boolean)
        : [];
    const storyIds: string[] =
      storiesLookup.status === 'fulfilled' && Array.isArray(storiesLookup.value.data)
        ? storiesLookup.value.data.map((row: any) => String(row.id)).filter(Boolean)
        : [];

    // Phase 2: Delete all leaf/child rows in parallel
    const leafDeletes: Array<Promise<void>> = [
      // Push tokens
      safeDeleteEq('user_push_tokens', 'seller_id', userId),
      // Live shopping & auction records
      safeDeleteEq('live_auction_bids', 'bidder_id', userId),
      safeDeleteEq('live_auctions', 'host_seller_id', userId),
      safeNullifyEq('live_auctions', 'highest_bidder_id', userId),
      safeDeleteEq('live_comments', 'sender_id', userId),
      safeDeleteEq('live_guests', 'guest_seller_id', userId),
      safeDeleteEq('live_viewers', 'viewer_seller_id', userId),
      safeDeleteEq('live_stream_reports', 'reporter_id', userId),
      safeDeleteEq('live_stream_reports', 'host_seller_id', userId),
      // Story views
      safeDeleteEq('story_views', 'viewer_id', userId),
      // Listing children & reports
      safeDeleteEq('listing_events', 'seller_id', userId),
      safeDeleteEq('listing_reports', 'seller_id', userId),
      safeDeleteEq('listing_reports', 'reporter_id', userId),
      safeDeleteEq('content_reports', 'target_seller_id', userId),
      safeDeleteEq('content_reports', 'reporter_id', userId),
      safeDeleteEq('reports', 'seller_id', userId),
      safeDeleteEq('buyer_leads', 'seller_id', userId),
      safeDeleteEq('buyer_leads', 'buyer_id', userId),
      // Social, notifications, reviews, calls, wallet
      safeDeleteEq('seller_follows', 'follower_id', userId),
      safeDeleteEq('seller_follows', 'following_id', userId),
      safeDeleteEq('seller_blocks', 'blocker_id', userId),
      safeDeleteEq('seller_blocks', 'blocked_id', userId),
      safeDeleteEq('notifications', 'recipient_id', userId),
      safeDeleteEq('notifications', 'actor_id', userId),
      safeDeleteEq('seller_reviews', 'seller_id', userId),
      safeDeleteEq('seller_reviews', 'reviewer_id', userId),
      safeDeleteEq('voice_calls', 'caller_id', userId),
      safeDeleteEq('voice_calls', 'callee_id', userId),
      safeDeleteEq('payment_orders', 'seller_id', userId),
      safeDeleteEq('wallet_transactions', 'seller_id', userId),
    ];

    if (storyIds.length > 0) {
      leafDeletes.push(safeDeleteIn('story_views', 'story_id', storyIds));
    }
    if (listingIds.length > 0) {
      leafDeletes.push(
        safeDeleteIn('listing_events', 'listing_id', listingIds),
        safeDeleteIn('listing_reports', 'listing_id', listingIds),
        safeDeleteIn('reports', 'listing_id', listingIds),
        safeDeleteIn('buyer_leads', 'matched_listing_id', listingIds)
      );
    }

    await Promise.allSettled(leafDeletes);

    // Phase 3: Delete parent content rows in parallel (fail if listings delete fails)
    const [, , listingsDeleteRes] = await Promise.all([
      safeDeleteEq('live_streams', 'host_seller_id', userId),
      safeDeleteEq('stories', 'seller_id', userId),
      supabaseAdmin.from('listings').delete().eq('seller_id', userId),
    ]);

    if (listingsDeleteRes.error) {
      console.error('[delete-account] listings delete failed:', listingsDeleteRes.error.message);
      return jsonResponse(
        {
          success: false,
          error: `Could not remove your listings: ${listingsDeleteRes.error.message}`,
        },
        500
      );
    }

    // Phase 4: Delete seller profile, then remove Auth user (revoking all sessions/tokens)
    const { error: sellerDeleteErr } = await supabaseAdmin
      .from('sellers')
      .delete()
      .eq('id', userId);
    if (sellerDeleteErr) {
      console.error('[delete-account] sellers delete failed:', sellerDeleteErr.message);
      return jsonResponse(
        {
          success: false,
          error: `Could not remove your profile: ${sellerDeleteErr.message}`,
        },
        500
      );
    }

    const { error: deleteAuthErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteAuthErr) {
      const authStatus = Number((deleteAuthErr as any)?.status || 0);
      const authMsg = String(deleteAuthErr.message || '').toLowerCase();
      const alreadyRemoved = authStatus === 404 || authMsg.includes('user not found');
      if (!alreadyRemoved) {
        console.error('[delete-account] auth.admin.deleteUser failed:', deleteAuthErr.message);
        return jsonResponse(
          {
            success: false,
            error: deleteAuthErr.message || 'Could not remove login credentials.',
          },
          500
        );
      }
    }

    return jsonResponse({ success: true, deletedUserId: userId });
  } catch (err: any) {
    console.warn('[delete-account] exception:', err);
    return jsonResponse(
      { success: false, error: err?.message || 'Failed to delete account.' },
      500
    );
  }
});
