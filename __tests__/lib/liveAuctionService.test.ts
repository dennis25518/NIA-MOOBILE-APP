import {
  computeNextMinBid,
  computeRemainingSeconds,
  formatAuctionCountdown,
  formatLiveTzs,
  LiveAuctionRecord,
  summarizeLiveSales,
} from '../../lib/live/liveAuctionService';

describe('liveAuctionService helpers', () => {
  describe('formatLiveTzs', () => {
    it('formats positive values with TZS prefix and commas', () => {
      expect(formatLiveTzs(25000)).toBe('TZS 25,000');
      expect(formatLiveTzs(1500000.4)).toBe('TZS 1,500,000');
    });

    it('returns TZS 0 for zero or invalid values', () => {
      expect(formatLiveTzs(0)).toBe('TZS 0');
      expect(formatLiveTzs(null)).toBe('TZS 0');
      expect(formatLiveTzs(-500)).toBe('TZS 0');
    });
  });

  describe('computeNextMinBid', () => {
    it('returns starting price when there are no bids yet', () => {
      expect(
        computeNextMinBid({
          starting_price_tzs: 10000,
          current_price_tzs: 10000,
          min_increment_tzs: 2000,
          bids_count: 0,
        })
      ).toBe(10000);
    });

    it('adds min increment after first bid', () => {
      expect(
        computeNextMinBid({
          starting_price_tzs: 10000,
          current_price_tzs: 14000,
          min_increment_tzs: 2000,
          bids_count: 3,
        })
      ).toBe(16000);
    });

    it('returns 0 when auction is null', () => {
      expect(computeNextMinBid(null)).toBe(0);
    });
  });

  describe('computeRemainingSeconds & formatAuctionCountdown', () => {
    it('computes remaining seconds accurately and clamps at 0', () => {
      const baseMs = new Date('2026-12-21T10:00:00.000Z').getTime();
      expect(computeRemainingSeconds('2026-12-21T10:00:14.200Z', baseMs)).toBe(15);
      expect(computeRemainingSeconds('2026-12-21T09:59:55.000Z', baseMs)).toBe(0);
      expect(computeRemainingSeconds(null, baseMs)).toBe(0);
    });

    it('formats mm:ss countdown', () => {
      expect(formatAuctionCountdown(5)).toBe('00:05');
      expect(formatAuctionCountdown(65)).toBe('01:05');
      expect(formatAuctionCountdown(-3)).toBe('00:00');
    });
  });

  describe('summarizeLiveSales', () => {
    it('aggregates sold auctions, buy-now quantities, and total bids', () => {
      const auctions: LiveAuctionRecord[] = [
        {
          id: 'a1',
          stream_id: 's1',
          host_seller_id: 'h1',
          mode: 'auction',
          title: 'Vintage Jacket',
          starting_price_tzs: 10000,
          current_price_tzs: 32000,
          min_increment_tzs: 2000,
          duration_sec: 30,
          anti_snipe_sec: 5,
          quantity_total: 1,
          quantity_remaining: 0,
          status: 'sold',
          highest_bidder_name: 'Juma',
          bids_count: 7,
          started_at: '2026-12-21T10:00:00.000Z',
        },
        {
          id: 'a2',
          stream_id: 's1',
          host_seller_id: 'h1',
          mode: 'buy_now',
          title: 'AirPods Case',
          starting_price_tzs: 10000,
          current_price_tzs: 10000,
          min_increment_tzs: 1000,
          duration_sec: 30,
          anti_snipe_sec: 0,
          quantity_total: 5,
          quantity_remaining: 2,
          status: 'active',
          highest_bidder_name: 'Amina',
          bids_count: 0,
          started_at: '2026-12-21T10:05:00.000Z',
        },
        {
          id: 'a3',
          stream_id: 's1',
          host_seller_id: 'h1',
          mode: 'auction',
          title: 'Unsold Cap',
          starting_price_tzs: 5000,
          current_price_tzs: 5000,
          min_increment_tzs: 1000,
          duration_sec: 30,
          anti_snipe_sec: 5,
          quantity_total: 1,
          quantity_remaining: 1,
          status: 'unsold',
          bids_count: 0,
          started_at: '2026-12-21T10:10:00.000Z',
        },
      ];

      const summary = summarizeLiveSales(auctions);
      expect(summary.soldCount).toBe(2);
      expect(summary.totalRevenueTzs).toBe(62000);
      expect(summary.totalBids).toBe(7);
      expect(summary.soldItems).toHaveLength(2);
    });
  });
});
