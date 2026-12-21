import { computeSellerAnalytics, ListingEventRow } from '../../lib/commerce/analyticsService';

function daysAgoIso(daysAgo: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

describe('computeSellerAnalytics (Option B)', () => {
  it('uses a rolling 7-day window ending today with accurate dayViews, dayCalls, dayOrders, and avgViews', () => {
    const events: ListingEventRow[] = [
      { id: 'e1', listing_id: 'l1', seller_id: 's1', event_type: 'view', created_at: daysAgoIso(0) },
      { id: 'e2', listing_id: 'l1', seller_id: 's1', event_type: 'view', created_at: daysAgoIso(0) },
      { id: 'e3', listing_id: 'l1', seller_id: 's1', event_type: 'view', created_at: daysAgoIso(3) },
      { id: 'e4', listing_id: 'l1', seller_id: 's1', event_type: 'call', created_at: daysAgoIso(0) },
      { id: 'e5', listing_id: 'l1', seller_id: 's1', event_type: 'order', created_at: daysAgoIso(1) },
      { id: 'e6', listing_id: 'l1', seller_id: 's1', event_type: 'view', created_at: daysAgoIso(6) },
    ];

    const stats = computeSellerAnalytics({
      myListings: [{ id: 'l1', title: 'iPhone 13', status: 'active', views_count: 4 }],
      events,
      duration: '7 days',
    });

    expect(stats.todayIndex).toBe(6);
    expect(stats.dayViews).toHaveLength(7);
    expect(stats.dayCalls).toHaveLength(7);
    expect(stats.dayOrders).toHaveLength(7);
    expect(stats.dayViews[6]).toBe(2);
    expect(stats.dayViews[3]).toBe(1);
    expect(stats.dayViews[0]).toBe(1);
    expect(stats.dayCalls[6]).toBe(1);
    expect(stats.dayOrders[5]).toBe(1);
    expect(stats.avgViews).toBe((4 / 7).toFixed(1));
  });

  it('computes order value (excluding declined), status counts, and buyer interest conversion rate', () => {
    const events: ListingEventRow[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `v-${idx}`,
      listing_id: 'l1',
      seller_id: 's1',
      event_type: 'view',
      created_at: daysAgoIso(idx % 5),
    }));
    events.push({
      id: 'c-1',
      listing_id: 'l1',
      seller_id: 's1',
      event_type: 'call',
      created_at: daysAgoIso(0),
    });

    const leads = [
      { id: 'o1', matched_listing_id: 'l1', budget_tzs: 50000, order_status: 'pending', created_at: daysAgoIso(0) },
      { id: 'o2', matched_listing_id: 'l1', budget_tzs: 75000, order_status: 'confirmed', created_at: daysAgoIso(1) },
      { id: 'o3', matched_listing_id: 'l1', budget_tzs: 99000, order_status: 'declined', created_at: daysAgoIso(1) },
    ];

    const stats = computeSellerAnalytics({
      myListings: [{ id: 'l1', title: 'Shoes', status: 'active', views_count: 10 }],
      events,
      leads,
      duration: '7 days',
    });

    expect(stats.totalOrders).toBe(2);
    expect(stats.orderValueTzs).toBe(125000);
    expect(stats.pendingOrdersCount).toBe(1);
    expect(stats.completedOrdersCount).toBe(1);
    // (1 call + 2 orders) / 10 views = 30%
    expect(stats.conversionRateLabel).toBe('30%');
    expect(stats.perPostStats.l1).toEqual({ views: 10, calls: 1, orders: 2 });
    expect(stats.insight?.title).toContain('1 pending order');
  });

  it('prioritizes high-view unconverted listing insight and zero-view listing insight', () => {
    const views: ListingEventRow[] = Array.from({ length: 6 }, (_, idx) => ({
      id: `hv-${idx}`,
      listing_id: 'l-hot',
      seller_id: 's1',
      event_type: 'view',
      created_at: daysAgoIso(0),
    }));

    const hotStats = computeSellerAnalytics({
      myListings: [
        { id: 'l-hot', title: 'Warawara Coat', status: 'active', views_count: 6 },
        { id: 'l-cold', title: 'Cap', status: 'active', views_count: 0 },
      ],
      events: views,
      leads: [],
      duration: '7 days',
    });

    expect(hotStats.insight?.listingId).toBe('l-hot');
    expect(hotStats.insight?.title).toContain('Warawara Coat');

    const coldStats = computeSellerAnalytics({
      myListings: [{ id: 'l-cold', title: 'Cap', status: 'active', views_count: 0 }],
      events: [],
      leads: [],
      duration: '7 days',
    });

    expect(coldStats.insight?.listingId).toBe('l-cold');
    expect(coldStats.insight?.title).toContain('0 views');
  });
});
