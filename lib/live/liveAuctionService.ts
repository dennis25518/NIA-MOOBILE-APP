import { supabase } from '../core/supabase';
import { sanitizeDisplayName, sanitizeListingTitle } from '../core/textNormalize';
import { sendPushNotification } from '../notifications/pushService';

export type LiveAuctionMode = 'auction' | 'buy_now';
export type LiveAuctionStatus = 'active' | 'sold' | 'unsold' | 'cancelled';

export interface LiveAuctionRecord {
  id: string;
  stream_id: string;
  host_seller_id: string;
  mode: LiveAuctionMode;
  listing_id?: string | null;
  title: string;
  image_url?: string | null;
  category?: string | null;
  starting_price_tzs: number;
  current_price_tzs: number;
  min_increment_tzs: number;
  duration_sec: number;
  anti_snipe_sec: number;
  quantity_total: number;
  quantity_remaining: number;
  status: LiveAuctionStatus;
  highest_bidder_id?: string | null;
  highest_bidder_name?: string | null;
  highest_bidder_avatar?: string | null;
  highest_bidder_phone?: string | null;
  bids_count: number;
  winning_order_id?: string | null;
  started_at: string;
  ends_at?: string | null;
  ended_at?: string | null;
  updated_at?: string | null;
}

export interface LiveAuctionBidRecord {
  id: string;
  auction_id: string;
  stream_id: string;
  bidder_id: string;
  bidder_name: string;
  bidder_avatar?: string | null;
  bidder_phone?: string | null;
  amount_tzs: number;
  created_at: string;
}

export interface LiveSalesSummary {
  soldCount: number;
  totalRevenueTzs: number;
  totalBids: number;
  soldItems: Array<{
    id: string;
    title: string;
    mode: LiveAuctionMode;
    priceTzs: number;
    buyerName: string;
    bidsCount: number;
    orderId?: string | null;
  }>;
}

export const formatLiveTzs = (amount?: number | null): string => {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return 'TZS 0';
  return `TZS ${Math.round(num).toLocaleString('en-US')}`;
};

export const computeNextMinBid = (
  auction?: Pick<
    LiveAuctionRecord,
    'starting_price_tzs' | 'current_price_tzs' | 'min_increment_tzs' | 'bids_count'
  > | null
): number => {
  if (!auction) return 0;
  const start = Math.max(0, Number(auction.starting_price_tzs || 0));
  const current = Math.max(0, Number(auction.current_price_tzs || 0));
  const step = Math.max(100, Number(auction.min_increment_tzs || 1000));
  const bids = Math.max(0, Number(auction.bids_count || 0));
  return bids === 0 ? start : current + step;
};

export const computeRemainingSeconds = (
  endsAt?: string | null,
  nowMs: number = Date.now()
): number => {
  if (!endsAt) return 0;
  const endMs = new Date(endsAt).getTime();
  if (!Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
};

export const formatAuctionCountdown = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const summarizeLiveSales = (auctions: LiveAuctionRecord[]): LiveSalesSummary => {
  const soldItems: LiveSalesSummary['soldItems'] = [];
  let totalRevenueTzs = 0;
  let totalBids = 0;

  for (const a of auctions || []) {
    totalBids += Math.max(0, Number(a?.bids_count || 0));
    const soldQty =
      a.mode === 'buy_now'
        ? Math.max(0, Number(a.quantity_total || 1) - Number(a.quantity_remaining || 0))
        : a.status === 'sold'
          ? 1
          : 0;
    if (soldQty > 0) {
      const revenue = Math.max(0, Number(a.current_price_tzs || 0)) * soldQty;
      totalRevenueTzs += revenue;
      soldItems.push({
        id: String(a.id),
        title: sanitizeListingTitle(a.title, 'Live Item'),
        mode: a.mode,
        priceTzs: revenue,
        buyerName: sanitizeDisplayName(a.highest_bidder_name, 'Buyer'),
        bidsCount: Math.max(0, Number(a.bids_count || 0)),
        orderId: a.winning_order_id || null,
      });
    }
  }

  return {
    soldCount: soldItems.length,
    totalRevenueTzs,
    totalBids,
    soldItems,
  };
};

const syncStreamPinnedHeader = async (params: {
  streamId: string;
  listingId?: string | null;
  title: string;
  priceTzs: number;
  imageUrl?: string | null;
}): Promise<void> => {
  try {
    await supabase
      .from('live_streams')
      .update({
        pinned_listing_id: params.listingId || null,
        pinned_listing_title: params.title,
        pinned_listing_price_tzs: params.priceTzs,
        pinned_listing_image: params.imageUrl || null,
        ...(params.imageUrl ? { cover_image: params.imageUrl } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.streamId);
  } catch {}
};

export async function startLiveAuction(params: {
  streamId: string;
  hostSellerId: string;
  title: string;
  startingPriceTzs: number;
  minIncrementTzs: number;
  durationSec: number;
  antiSnipeSec?: number;
  listingId?: string | null;
  imageUrl?: string | null;
  category?: string | null;
}): Promise<{ ok: boolean; auction?: LiveAuctionRecord; error?: string }> {
  const cleanTitle = sanitizeListingTitle(params.title, 'Live Auction Item');
  const startPrice = Math.max(500, Math.round(Number(params.startingPriceTzs || 0)));
  const minStep = Math.max(100, Math.round(Number(params.minIncrementTzs || 1000)));
  const durationSec = Math.max(10, Math.min(600, Math.round(Number(params.durationSec || 30))));
  const antiSnipeSec = Math.max(0, Math.min(30, Math.round(Number(params.antiSnipeSec ?? 5))));
  const now = new Date();
  const endsAt = new Date(now.getTime() + durationSec * 1000).toISOString();

  try {
    await supabase
      .from('live_auctions')
      .update({
        status: 'cancelled',
        ended_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq('stream_id', params.streamId)
      .eq('status', 'active');

    const { data, error } = await supabase
      .from('live_auctions')
      .insert({
        stream_id: params.streamId,
        host_seller_id: String(params.hostSellerId),
        mode: 'auction',
        listing_id: params.listingId ? String(params.listingId) : null,
        title: cleanTitle,
        image_url: params.imageUrl || null,
        category: params.category || 'general',
        starting_price_tzs: startPrice,
        current_price_tzs: startPrice,
        min_increment_tzs: minStep,
        duration_sec: durationSec,
        anti_snipe_sec: antiSnipeSec,
        quantity_total: 1,
        quantity_remaining: 1,
        status: 'active',
        bids_count: 0,
        started_at: now.toISOString(),
        ends_at: endsAt,
      })
      .select('*')
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || 'Could not start live auction.' };
    }

    void syncStreamPinnedHeader({
      streamId: params.streamId,
      listingId: params.listingId,
      title: cleanTitle,
      priceTzs: startPrice,
      imageUrl: params.imageUrl,
    });

    return { ok: true, auction: data as LiveAuctionRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not start live auction.' };
  }
}

export async function startLiveBuyNow(params: {
  streamId: string;
  hostSellerId: string;
  title: string;
  priceTzs: number;
  quantity: number;
  listingId?: string | null;
  imageUrl?: string | null;
  category?: string | null;
}): Promise<{ ok: boolean; auction?: LiveAuctionRecord; error?: string }> {
  const cleanTitle = sanitizeListingTitle(params.title, 'Flash Deal Item');
  const price = Math.max(500, Math.round(Number(params.priceTzs || 0)));
  const qty = Math.max(1, Math.min(999, Math.round(Number(params.quantity || 1))));
  const nowIso = new Date().toISOString();

  try {
    await supabase
      .from('live_auctions')
      .update({
        status: 'cancelled',
        ended_at: nowIso,
        updated_at: nowIso,
      })
      .eq('stream_id', params.streamId)
      .eq('status', 'active');

    const { data, error } = await supabase
      .from('live_auctions')
      .insert({
        stream_id: params.streamId,
        host_seller_id: String(params.hostSellerId),
        mode: 'buy_now',
        listing_id: params.listingId ? String(params.listingId) : null,
        title: cleanTitle,
        image_url: params.imageUrl || null,
        category: params.category || 'general',
        starting_price_tzs: price,
        current_price_tzs: price,
        min_increment_tzs: 1000,
        duration_sec: 30,
        anti_snipe_sec: 0,
        quantity_total: qty,
        quantity_remaining: qty,
        status: 'active',
        bids_count: 0,
        started_at: nowIso,
        ends_at: null,
      })
      .select('*')
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || 'Could not pin Buy It Now item.' };
    }

    void syncStreamPinnedHeader({
      streamId: params.streamId,
      listingId: params.listingId,
      title: cleanTitle,
      priceTzs: price,
      imageUrl: params.imageUrl,
    });

    return { ok: true, auction: data as LiveAuctionRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not pin Buy It Now item.' };
  }
}

export async function cancelLiveAuction(auctionId: string): Promise<void> {
  if (!auctionId) return;
  try {
    const nowIso = new Date().toISOString();
    await supabase
      .from('live_auctions')
      .update({ status: 'cancelled', ended_at: nowIso, updated_at: nowIso })
      .eq('id', auctionId)
      .eq('status', 'active');
  } catch {}
}

export async function fetchActiveStreamAuction(
  streamId: string
): Promise<LiveAuctionRecord | null> {
  if (!streamId) return null;
  try {
    const { data, error } = await supabase
      .from('live_auctions')
      .select('*')
      .eq('stream_id', streamId)
      .eq('status', 'active')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return data as LiveAuctionRecord;
  } catch {
    return null;
  }
}

export async function fetchStreamAuctions(
  streamId: string
): Promise<LiveAuctionRecord[]> {
  if (!streamId) return [];
  try {
    const { data, error } = await supabase
      .from('live_auctions')
      .select('*')
      .eq('stream_id', streamId)
      .order('started_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) return [];
    return data as LiveAuctionRecord[];
  } catch {
    return [];
  }
}

export async function placeLiveBid(params: {
  auctionId: string;
  amountTzs: number;
  bidderName: string;
  bidderAvatar?: string | null;
  bidderPhone?: string | null;
}): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  amountTzs?: number;
  endsAt?: string | null;
  extended?: boolean;
  minRequiredTzs?: number;
  serverOffsetMs?: number;
}> {
  try {
    const { data, error } = await supabase.rpc('place_live_bid', {
      p_auction_id: params.auctionId,
      p_amount_tzs: Math.round(params.amountTzs),
      p_bidder_name: sanitizeDisplayName(params.bidderName, 'Nia Buyer'),
      p_bidder_avatar: params.bidderAvatar || null,
      p_bidder_phone: params.bidderPhone || null,
    });

    if (error) {
      return { ok: false, error: error.message || 'Could not place bid.' };
    }

    const res: any = data || {};
    const serverOffsetMs = res.server_now
      ? new Date(res.server_now).getTime() - Date.now()
      : undefined;

    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        error: res.error || 'Bid rejected.',
        minRequiredTzs: res.min_required_tzs ? Number(res.min_required_tzs) : undefined,
        serverOffsetMs,
      };
    }

    return {
      ok: true,
      amountTzs: Number(res.amount_tzs || params.amountTzs),
      endsAt: res.ends_at || null,
      extended: Boolean(res.extended),
      serverOffsetMs,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not place bid.' };
  }
}

export async function finalizeLiveAuction(params: {
  auction: LiveAuctionRecord;
  actorSellerId?: string | null;
}): Promise<{
  ok: boolean;
  status?: LiveAuctionStatus;
  winningOrderId?: string | null;
  highestBidderId?: string | null;
  highestBidderName?: string | null;
  currentPriceTzs?: number;
  alreadyFinalized?: boolean;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('finalize_live_auction', {
      p_auction_id: params.auction.id,
    });

    if (error) {
      return { ok: false, error: error.message || 'Could not finalize auction.' };
    }

    const res: any = data || {};
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not finalize auction.' };
    }

    if (res.status === 'sold' && !res.already_finalized) {
      const winnerName = sanitizeDisplayName(res.highest_bidder_name, 'Buyer');
      const priceLabel = formatLiveTzs(res.current_price_tzs ?? params.auction.current_price_tzs);
      void sendPushNotification({
        recipientSellerId: String(params.auction.host_seller_id),
        actorSellerId: res.highest_bidder_id ? String(res.highest_bidder_id) : params.actorSellerId || null,
        type: 'order',
        channelId: 'orders',
        title: 'Live Auction Sold!',
        body: `${winnerName} won "${params.auction.title}" for ${priceLabel}.`,
        data: {
          route: 'notifications',
          orderId: res.winning_order_id || undefined,
          listingId: params.auction.listing_id || undefined,
          listingTitle: params.auction.title,
          listingImage: params.auction.image_url || undefined,
          priceTzs: Number(res.current_price_tzs || params.auction.current_price_tzs),
        },
      });
    }

    return {
      ok: true,
      status: res.status as LiveAuctionStatus,
      winningOrderId: res.winning_order_id || null,
      highestBidderId: res.highest_bidder_id || null,
      highestBidderName: res.highest_bidder_name || null,
      currentPriceTzs: Number(res.current_price_tzs || params.auction.current_price_tzs),
      alreadyFinalized: Boolean(res.already_finalized),
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not finalize auction.' };
  }
}

export async function purchaseLiveBuyNow(params: {
  auction: LiveAuctionRecord;
  quantity: number;
  fulfillment: 'pickup' | 'delivery';
  buyerId?: string | null;
  buyerName: string;
  buyerPhone: string;
  buyerAvatar?: string | null;
  location?: string | null;
  notes?: string | null;
}): Promise<{
  ok: boolean;
  orderId?: string | null;
  totalTzs?: number;
  quantityRemaining?: number;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('purchase_live_buy_now', {
      p_auction_id: params.auction.id,
      p_quantity: Math.max(1, Math.round(params.quantity)),
      p_fulfillment: params.fulfillment,
      p_buyer_name: sanitizeDisplayName(params.buyerName, 'Nia Buyer'),
      p_buyer_phone: params.buyerPhone.trim(),
      p_location: params.location?.trim() || null,
      p_notes: params.notes?.trim() || null,
    });

    if (error) {
      return { ok: false, error: error.message || 'Could not complete order.' };
    }

    const res: any = data || {};
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not complete order.' };
    }

    const qtyLabel = params.quantity > 1 ? `${params.quantity}× ` : '';
    const totalLabel = formatLiveTzs(res.total_tzs);
    void sendPushNotification({
      recipientSellerId: String(params.auction.host_seller_id),
      actorSellerId: params.buyerId ? String(params.buyerId) : null,
      type: 'order',
      channelId: 'orders',
      title: 'New Live Order!',
      body: `${sanitizeDisplayName(params.buyerName, 'Buyer')} bought ${qtyLabel}"${params.auction.title}" (${totalLabel}).`,
      data: {
        route: 'notifications',
        orderId: res.order_id || undefined,
        listingId: params.auction.listing_id || undefined,
        listingTitle: params.auction.title,
        listingImage: params.auction.image_url || undefined,
        actorAvatar: params.buyerAvatar || null,
        buyerName: params.buyerName,
        buyerPhone: params.buyerPhone,
        priceTzs: Number(res.total_tzs || 0),
      },
    });

    return {
      ok: true,
      orderId: res.order_id || null,
      totalTzs: Number(res.total_tzs || 0),
      quantityRemaining:
        typeof res.quantity_remaining === 'number' ? res.quantity_remaining : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not complete order.' };
  }
}

export async function confirmLiveWinnerFulfillment(params: {
  orderId: string;
  fulfillment: 'pickup' | 'delivery';
  location?: string | null;
  buyerPhone: string;
  notes?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('update_live_order_fulfillment', {
      p_order_id: params.orderId,
      p_fulfillment: params.fulfillment,
      p_location: params.location?.trim() || null,
      p_buyer_phone: params.buyerPhone.trim(),
      p_notes: params.notes?.trim() || null,
    });
    if (error) {
      return { ok: false, error: error.message || 'Could not update order details.' };
    }
    const res: any = data || {};
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not update order details.' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not update order details.' };
  }
}

export function subscribeToStreamAuctions(
  streamId: string,
  onAuctionChange: (auction: LiveAuctionRecord, eventType: 'INSERT' | 'UPDATE' | 'DELETE') => void
): () => void {
  if (!streamId) return () => {};
  const channel = supabase
    .channel(`nia_live_auctions_${streamId}_${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_auctions',
        filter: `stream_id=eq.${streamId}`,
      },
      (payload: any) => {
        const record = (payload.new || payload.old) as LiveAuctionRecord | undefined;
        if (!record?.id) return;
        const evt =
          payload.eventType === 'INSERT' || payload.eventType === 'DELETE'
            ? payload.eventType
            : 'UPDATE';
        onAuctionChange(record, evt);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
