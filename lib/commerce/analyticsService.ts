import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../core/supabase';
import { DurationOption } from '../../types/marketplace';

export type ListingEventType = 'view' | 'call' | 'order' | 'sms';

export interface ListingEventRow {
  id: string;
  listing_id: string;
  seller_id: string;
  event_type: string;
  created_at: string;
}

export interface FollowerPeriodStats {
  totalFollowers: number;
  newFollowersInPeriod: number;
  prevPeriodFollowers: number;
}

export interface ComputedSellerAnalytics {
  totalViews: number;
  totalCalls: number;
  totalOrders: number;
  totalTexts: number;
  totalReports: number;
  followersCount: number;
  newFollowersCount: number;
  followersDeltaLabel: string;
  followersTrend: 'up' | 'down' | 'flat';
  viewsGrowthLabel: string;
  viewsGrowthTrend: 'up' | 'down' | 'flat';
  callsGrowthLabel: string;
  callsGrowthTrend: 'up' | 'down' | 'flat';
  ordersDeltaLabel: string;
  ordersGrowthTrend: 'up' | 'down' | 'flat';
  sparklinePoints: number[];
  days: string[];
  dayDates: string[];
  todayIndex: number;
  dayViews: number[];
  maxDayViews: number;
  peakDay: string;
  peakCount: number;
  avgViews: string;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Returns YYYY-MM-DD in the user's local timezone (e.g. EAT UTC+3)
 * so midnight rollovers (e.g. Thu 26 -> Fri 27) bucket accurately per day.
 */
export function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function parseDurationDays(duration: DurationOption | string): number {
  if (duration.includes('90')) return 90;
  if (duration.includes('60')) return 60;
  if (duration.includes('30')) return 30;
  if (duration.includes('14')) return 14;
  return 7;
}

/**
 * Logs a real timestamped interaction into public.listing_events
 * matching the existing web + mobile schema (listing_id, seller_id, event_type).
 * Returns the created event row (or synthetic local row) so UI state updates instantly.
 */
export async function trackListingEvent(params: {
  listingId: string;
  sellerId?: string | null;
  eventType: ListingEventType;
  currentSellerId?: string | null;
}): Promise<ListingEventRow | null> {
  const { listingId, sellerId, eventType } = params;
  if (!listingId || !sellerId) return null;

  const createdAt = new Date().toISOString();
  try {
    const { data, error } = await supabase
      .from('listing_events')
      .insert({
        listing_id: String(listingId),
        seller_id: sellerId,
        event_type: eventType,
      })
      .select('id, listing_id, seller_id, event_type, created_at')
      .maybeSingle();

    if (error) {
      console.warn('[analyticsService] listing_events insert warning:', error.message);
      return null;
    }

    return (
      (data as ListingEventRow) || {
        id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        listing_id: String(listingId),
        seller_id: sellerId,
        event_type: eventType,
        created_at: createdAt,
      }
    );
  } catch (err: any) {
    console.warn('[analyticsService] trackListingEvent error:', err?.message);
    return null;
  }
}

const VIEW_DEDUP_STORAGE_KEY = '@nia_viewed_listings_24h_v1';
const VIEW_COOLDOWN_MS = 24 * 60 * 60 * 1000;
let viewedCache: Record<string, number> | null = null;

async function getPrunedViewCache(): Promise<Record<string, number>> {
  const now = Date.now();
  if (!viewedCache) {
    try {
      const raw = await AsyncStorage.getItem(VIEW_DEDUP_STORAGE_KEY);
      viewedCache = raw ? JSON.parse(raw) : {};
    } catch {
      viewedCache = {};
    }
  }

  const pruned: Record<string, number> = {};
  for (const [key, ts] of Object.entries(viewedCache || {})) {
    if (typeof ts === 'number' && now - ts < VIEW_COOLDOWN_MS) {
      pruned[key] = ts;
    }
  }
  viewedCache = pruned;
  return pruned;
}

/**
 * Records at most 1 view per viewer per listing per 24h, blocking seller self-views
 * both client-side and via the atomic `record_listing_view` Supabase RPC.
 */
export async function recordUniqueListingView(params: {
  listingId: string;
  sellerId?: string | null;
  currentSellerId?: string | null;
  currentViewsCount?: number;
}): Promise<{ counted: boolean; viewsCount?: number }> {
  const { listingId, sellerId, currentSellerId, currentViewsCount } = params;
  if (!listingId) return { counted: false };

  // 1. Block creator self-views immediately
  if (currentSellerId && sellerId && String(currentSellerId) === String(sellerId)) {
    return { counted: false };
  }

  // 2. Enforce 24h client cooldown persisted across app restarts
  const cacheKey = `${currentSellerId || 'guest'}:${listingId}`;
  const cache = await getPrunedViewCache();
  const lastViewedAt = cache[cacheKey];
  if (typeof lastViewedAt === 'number' && Date.now() - lastViewedAt < VIEW_COOLDOWN_MS) {
    return { counted: false };
  }

  cache[cacheKey] = Date.now();
  viewedCache = cache;
  AsyncStorage.setItem(VIEW_DEDUP_STORAGE_KEY, JSON.stringify(cache)).catch(() => {});

  // 3. Call atomic server-side deduplication RPC
  try {
    const { data, error } = await supabase.rpc('record_listing_view', {
      p_listing_id: String(listingId),
      p_viewer_id: currentSellerId ? String(currentSellerId) : '',
    });

    if (!error && data && typeof data === 'object') {
      const payload = data as { counted?: boolean; views_count?: number };
      return {
        counted: Boolean(payload.counted),
        viewsCount:
          typeof payload.views_count === 'number' ? payload.views_count : undefined,
      };
    }

    // 4. Graceful fallback only if the SQL migration has not been applied yet
    const isMissingRpc =
      error?.code === 'PGRST202' ||
      error?.code === '42883' ||
      String(error?.message || '').toLowerCase().includes('record_listing_view');

    if (isMissingRpc) {
      const nextCount = Number(currentViewsCount || 0) + 1;
      try {
        await supabase
          .from('listings')
          .update({ views_count: nextCount })
          .eq('id', listingId);
      } catch {}
      await trackListingEvent({
        listingId: String(listingId),
        sellerId,
        eventType: 'view',
        currentSellerId,
      });
      return { counted: true, viewsCount: nextCount };
    }

    return { counted: false };
  } catch {
    return { counted: false };
  }
}

/**
 * Fetches 2x the selected duration of listing_events so we can compute exact
 * current-period totals AND previous-period growth percentages.
 */
export async function fetchSellerAnalyticsEvents(
  sellerId: string,
  durationDays: number
): Promise<ListingEventRow[]> {
  if (!sellerId) return [];
  try {
    const windowDays = Math.min(180, Math.max(14, durationDays * 2));
    const sinceIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from('listing_events')
      .select('id, listing_id, seller_id, event_type, created_at')
      .eq('seller_id', sellerId)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(2000);

    if (error || !Array.isArray(data)) return [];
    return data as ListingEventRow[];
  } catch {
    return [];
  }
}

/**
 * Fetches live total followers and period-over-period new followers
 * from public.seller_follows for the seller.
 */
export async function fetchSellerFollowerStats(
  sellerId: string,
  durationDays: number
): Promise<FollowerPeriodStats> {
  if (!sellerId) {
    return { totalFollowers: 0, newFollowersInPeriod: 0, prevPeriodFollowers: 0 };
  }
  try {
    const { data, error } = await supabase
      .from('seller_follows')
      .select('created_at')
      .eq('following_id', sellerId);

    if (error || !Array.isArray(data)) {
      return { totalFollowers: 0, newFollowersInPeriod: 0, prevPeriodFollowers: 0 };
    }

    const now = new Date();
    const todayMidnight = getLocalMidnight(now);
    const DAY_MS = 24 * 60 * 60 * 1000;
    const currentStartMs = todayMidnight.getTime() - (durationDays - 1) * DAY_MS;
    const currentEndMs = todayMidnight.getTime() + DAY_MS - 1;
    const prevStartMs = currentStartMs - durationDays * DAY_MS;

    let newFollowersInPeriod = 0;
    let prevPeriodFollowers = 0;

    data.forEach((row: any) => {
      const ts = row?.created_at ? new Date(row.created_at).getTime() : NaN;
      if (isNaN(ts)) return;
      if (ts >= currentStartMs && ts <= currentEndMs) {
        newFollowersInPeriod += 1;
      } else if (ts >= prevStartMs && ts < currentStartMs) {
        prevPeriodFollowers += 1;
      }
    });

    return {
      totalFollowers: data.length,
      newFollowersInPeriod,
      prevPeriodFollowers,
    };
  } catch {
    return { totalFollowers: 0, newFollowersInPeriod: 0, prevPeriodFollowers: 0 };
  }
}

function classifyEventType(rawType: string): 'view' | 'call' | 'order' | 'other' {
  const t = String(rawType || '').toLowerCase().trim();
  if (t === 'view' || t === 'views' || t === 'page_view' || t === 'listing_view') return 'view';
  if (t === 'call' || t === 'calls' || t === 'phone_call' || t === 'call_click') return 'call';
  if (
    t === 'order' ||
    t === 'orders' ||
    t === 'direct_order' ||
    t === 'sms' ||
    t === 'text' ||
    t === 'inquiry' ||
    t === 'whatsapp'
  ) {
    return 'order';
  }
  return 'other';
}

function buildGrowthBadge(
  current: number,
  previous: number
): { label: string; trend: 'up' | 'down' | 'flat' } {
  const diff = current - previous;

  if (previous === 0) {
    if (current === 0) {
      return { label: '0% vs last period', trend: 'flat' };
    }
    return { label: `+${current} this period`, trend: 'up' };
  }

  if (diff === 0) {
    return { label: '0% vs last period', trend: 'flat' };
  }

  const pct = (diff / previous) * 100;

  // For tiny baselines (e.g. 1 view last week -> 11 views this week = +1000%, or 1 -> 0 = -100%),
  // show the clean exact count delta instead of noisy extreme percentages.
  if (previous < 5 && Math.abs(pct) >= 100) {
    return {
      label: `${diff > 0 ? '+' : ''}${diff} vs last period`,
      trend: diff > 0 ? 'up' : 'down',
    };
  }

  if (Math.abs(pct) < 0.05) {
    return { label: '0% vs last period', trend: 'flat' };
  }

  const capped = Math.abs(pct) > 999 ? (pct > 0 ? '+999%' : '-999%') : `${pct > 0 ? '+' : ''}${Math.abs(pct) >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
  return {
    label: `${capped} vs last period`,
    trend: pct > 0 ? 'up' : 'down',
  };
}

/**
 * Computes 100% real analytics from public.listing_events + seller's listings
 * grouped by exact local calendar days (so Thu 26 stays on Thu 26 and Fri 27
 * automatically opens a new day slot at midnight).
 */
export function computeSellerAnalytics(params: {
  myListings: any[];
  events: ListingEventRow[];
  duration: DurationOption;
  followerStats?: FollowerPeriodStats | null;
  fallbackFollowersCount?: number;
}): ComputedSellerAnalytics {
  const { myListings, events, duration, followerStats, fallbackFollowersCount = 0 } = params;
  const durationDays = parseDurationDays(duration);
  const now = new Date();
  const todayMidnight = getLocalMidnight(now);
  const DAY_MS = 24 * 60 * 60 * 1000;

  // Current window: last `durationDays` local calendar days INCLUDING today
  // Previous window: the `durationDays` local calendar days immediately before that
  const currentStartMs = todayMidnight.getTime() - (durationDays - 1) * DAY_MS;
  const currentEndMs = todayMidnight.getTime() + DAY_MS - 1;
  const prevStartMs = currentStartMs - durationDays * DAY_MS;

  // Build exact daily map for every local calendar day in the current window
  const dailyViewsMap = new Map<string, number>();
  const windowDateKeys: string[] = [];
  for (let i = durationDays - 1; i >= 0; i--) {
    const d = new Date(todayMidnight.getTime() - i * DAY_MS);
    const key = getLocalDateKey(d);
    windowDateKeys.push(key);
    dailyViewsMap.set(key, 0);
  }

  // Current calendar week: Monday -> Sunday (e.g. Mon 23, Tue 24, ..., Thu 26, Fri 27, Sat 28, Sun 29)
  const todayJsDay = todayMidnight.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const todayMonIndex = todayJsDay === 0 ? 6 : todayJsDay - 1; // 0=Mon .. 6=Sun
  const mondayMidnight = new Date(todayMidnight.getTime() - todayMonIndex * DAY_MS);

  const weekKeys: string[] = [];
  const days: string[] = [];
  const dayDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(mondayMidnight.getTime() + i * DAY_MS);
    const key = getLocalDateKey(d);
    weekKeys.push(key);
    days.push(WEEKDAY_SHORT[d.getDay()]);
    dayDates.push(String(d.getDate()));
    if (!dailyViewsMap.has(key)) {
      dailyViewsMap.set(key, 0);
    }
  }

  // Aggregate totals across the seller's listings (for legacy counts & reports)
  const listingTotalViews = myListings.reduce((sum, item) => sum + (Number(item.views_count) || 0), 0);
  const listingTotalCalls = myListings.reduce((sum, item) => sum + (Number(item.calls_count) || 0), 0);
  const listingTotalTexts = myListings.reduce((sum, item) => sum + (Number(item.texts_count) || 0), 0);
  const listingTotalOrders = myListings.reduce(
    (sum, item) => sum + (Number(item.orders_count) || Number(item.texts_count) || 0),
    0
  );
  const totalReports = myListings.reduce((sum, item) => sum + (Number(item.reports_count) || 0), 0);

  let currViews = 0;
  let prevViews = 0;
  let currCalls = 0;
  let prevCalls = 0;
  let currOrders = 0;
  let prevOrders = 0;

  events.forEach((ev) => {
    const d = new Date(ev.created_at);
    const ts = d.getTime();
    if (isNaN(ts)) return;
    const kind = classifyEventType(ev.event_type);

    if (ts >= currentStartMs && ts <= currentEndMs) {
      if (kind === 'view') {
        currViews += 1;
        const key = getLocalDateKey(d);
        if (dailyViewsMap.has(key)) {
          dailyViewsMap.set(key, (dailyViewsMap.get(key) || 0) + 1);
        }
      } else if (kind === 'call') {
        currCalls += 1;
      } else if (kind === 'order') {
        currOrders += 1;
      }
    } else if (ts >= prevStartMs && ts < currentStartMs) {
      if (kind === 'view') prevViews += 1;
      else if (kind === 'call') prevCalls += 1;
      else if (kind === 'order') prevOrders += 1;
    }
  });

  // Reconcile any untracked residual views from listings.views_count onto the
  // listing's exact local calendar day (so Thu 26 views stay pinned on Thu 26)
  const trackedViewsByListing = new Map<string, number>();
  events.forEach((ev) => {
    if (classifyEventType(ev.event_type) === 'view') {
      const lid = String(ev.listing_id);
      trackedViewsByListing.set(lid, (trackedViewsByListing.get(lid) || 0) + 1);
    }
  });

  let reconciledViews = 0;
  myListings.forEach((item) => {
    const lid = String(item.id);
    const dbViews = Number(item.views_count) || 0;
    const loggedViews = trackedViewsByListing.get(lid) || 0;
    const residual = Math.max(0, dbViews - loggedViews);
    if (residual <= 0) return;

    const tsRaw = item.updated_at || item.created_at;
    const d = tsRaw ? new Date(tsRaw) : now;
    const ts = d.getTime();
    if (!isNaN(ts) && ts >= currentStartMs && ts <= currentEndMs) {
      reconciledViews += residual;
      const key = getLocalDateKey(d);
      if (dailyViewsMap.has(key)) {
        dailyViewsMap.set(key, (dailyViewsMap.get(key) || 0) + residual);
      }
    }
  });

  const effectiveCurrViews = currViews + reconciledViews;
  const hasAnyEvents = events.length > 0;
  const totalViews = hasAnyEvents ? currViews : effectiveCurrViews > 0 ? effectiveCurrViews : listingTotalViews;
  const totalCalls = hasAnyEvents ? currCalls : listingTotalCalls;
  const totalOrders = hasAnyEvents ? currOrders : listingTotalOrders;

  // Always compare apples-to-apples (real current-window events vs real previous-window events)
  // so legacy lifetime listing views never inflate the "% vs last period" badge.
  const viewsGrowth = buildGrowthBadge(currViews, prevViews);
  const callsGrowth = buildGrowthBadge(currCalls, prevCalls);
  const ordersGrowth = buildGrowthBadge(currOrders, prevOrders);
  const ordersDeltaLabel =
    totalOrders === 0 && prevOrders === 0
      ? '0 this period'
      : prevOrders > 0
      ? ordersGrowth.label
      : `+${totalOrders} this period`;
  const ordersGrowthTrend: 'up' | 'down' | 'flat' =
    totalOrders === 0 && prevOrders === 0
      ? 'flat'
      : prevOrders > 0
      ? ordersGrowth.trend
      : 'up';

  // Build exact day-by-day Sparkline across the selected duration window
  const rawDailySeries = windowDateKeys.map((k) => dailyViewsMap.get(k) || 0);
  // Downsample to at most 14 clean buckets for 30/60/90d; keep exact 1-per-day for 7d/14d
  let sparkSeries: number[];
  if (rawDailySeries.length <= 14) {
    sparkSeries = rawDailySeries;
  } else {
    const targetBuckets = 12;
    sparkSeries = [];
    for (let b = 0; b < targetBuckets; b++) {
      const startIdx = Math.floor((b / targetBuckets) * rawDailySeries.length);
      const endIdx = Math.floor(((b + 1) / targetBuckets) * rawDailySeries.length);
      let sum = 0;
      for (let j = startIdx; j < endIdx; j++) sum += rawDailySeries[j];
      sparkSeries.push(sum);
    }
  }
  const maxSpark = Math.max(...sparkSeries, 0);
  const sparklinePoints =
    maxSpark > 0
      ? sparkSeries.map((val) => Number((val / maxSpark).toFixed(3)))
      : sparkSeries.map(() => 0);

  // Mon -> Sun current week Activity Bar Chart values (exact per calendar day)
  const dayViews = weekKeys.map((k) => dailyViewsMap.get(k) || 0);
  const maxDayCount = Math.max(...dayViews, 0);
  const maxDayViews = Math.max(maxDayCount, 1);
  const peakIndex = dayViews.indexOf(maxDayCount);
  const peakDay = maxDayCount > 0 ? `${days[peakIndex]} ${dayDates[peakIndex]}` : '—';
  const peakCount = maxDayCount;
  const total7DayViews = dayViews.reduce((a, b) => a + b, 0);
  const avgViews = (total7DayViews / 7).toFixed(1);

  const followersCount = followerStats
    ? followerStats.totalFollowers
    : Number(fallbackFollowersCount || 0);
  const newFollowersCount = followerStats ? followerStats.newFollowersInPeriod : 0;
  const followersDeltaLabel =
    newFollowersCount > 0 ? `+${newFollowersCount} this period` : '0 new this period';
  const followersTrend: 'up' | 'down' | 'flat' = newFollowersCount > 0 ? 'up' : 'flat';

  return {
    totalViews,
    totalCalls,
    totalOrders,
    totalTexts: listingTotalTexts,
    totalReports,
    followersCount,
    newFollowersCount,
    followersDeltaLabel,
    followersTrend,
    viewsGrowthLabel: viewsGrowth.label,
    viewsGrowthTrend: viewsGrowth.trend,
    callsGrowthLabel: callsGrowth.label,
    callsGrowthTrend: callsGrowth.trend,
    ordersDeltaLabel,
    ordersGrowthTrend,
    sparklinePoints,
    days,
    dayDates,
    todayIndex: todayMonIndex,
    dayViews,
    maxDayViews,
    peakDay,
    peakCount,
    avgViews,
  };
}
