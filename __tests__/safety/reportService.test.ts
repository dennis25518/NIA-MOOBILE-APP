import { REPORT_REASONS, submitContentReport } from '../../lib/safety/reportService';
import { supabase } from '../../lib/core/supabase';

jest.mock('../../lib/core/supabase', () => ({
  supabase: {
    from: jest.fn(),
  },
}));

const mockFrom = supabase.from as jest.Mock;

describe('Content reporting and safety service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('REPORT_REASONS', () => {
    it('defines non-empty id, label, and description for every report reason', () => {
      expect(REPORT_REASONS.length).toBeGreaterThan(0);
      for (const reason of REPORT_REASONS) {
        expect(reason.id.trim().length).toBeGreaterThan(0);
        expect(reason.label.trim().length).toBeGreaterThan(0);
        expect(reason.description.trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe('submitContentReport', () => {
    it('rejects reports missing a target ID or reason without calling Supabase', async () => {
      expect(
        await submitContentReport({ targetType: 'listing', targetId: '', reason: 'Spam' })
      ).toEqual({
        ok: false,
        error: 'Please select a reason for your report.',
      });

      expect(
        await submitContentReport({ targetType: 'story', targetId: 'story-1', reason: '   ' })
      ).toEqual({
        ok: false,
        error: 'Please select a reason for your report.',
      });

      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('inserts into content_reports and trims details to 600 characters', async () => {
      const insertMock = jest.fn().mockResolvedValueOnce({ error: null });
      mockFrom.mockReturnValueOnce({ insert: insertMock });

      const longDetails = `  ${'x'.repeat(700)}  `;
      const result = await submitContentReport({
        targetType: 'listing',
        targetId: 'post-99',
        targetSellerId: 'seller-2',
        reporterId: 'seller-1',
        reason: ' Scam or fraud ',
        details: longDetails,
      });

      expect(result).toEqual({ ok: true });
      expect(mockFrom).toHaveBeenCalledWith('content_reports');
      expect(insertMock).toHaveBeenCalledWith({
        target_type: 'listing',
        target_id: 'post-99',
        target_seller_id: 'seller-2',
        reporter_id: 'seller-1',
        reason: 'Scam or fraud',
        details: 'x'.repeat(600),
      });
    });

    it('falls back to listing_reports when content_reports rejects a listing report', async () => {
      const unifiedInsert = jest.fn().mockResolvedValueOnce({ error: { message: 'missing table' } });
      const listingInsert = jest.fn().mockResolvedValueOnce({ error: null });

      mockFrom
        .mockReturnValueOnce({ insert: unifiedInsert })
        .mockReturnValueOnce({ insert: listingInsert });

      const result = await submitContentReport({
        targetType: 'listing',
        targetId: 'post-1',
        reason: 'Spam',
      });

      expect(result).toEqual({ ok: true });
      expect(mockFrom).toHaveBeenNthCalledWith(1, 'content_reports');
      expect(mockFrom).toHaveBeenNthCalledWith(2, 'listing_reports');
    });

    it('falls back to reports for non-listing targets when content_reports fails', async () => {
      const unifiedInsert = jest.fn().mockResolvedValueOnce({ error: { message: 'missing table' } });
      const fallbackInsert = jest.fn().mockResolvedValueOnce({ error: null });

      mockFrom
        .mockReturnValueOnce({ insert: unifiedInsert })
        .mockReturnValueOnce({ insert: fallbackInsert });

      const result = await submitContentReport({
        targetType: 'story',
        targetId: 'story-7',
        reason: 'Inappropriate',
        details: 'Offensive clip',
      });

      expect(result).toEqual({ ok: true });
      expect(mockFrom).toHaveBeenNthCalledWith(1, 'content_reports');
      expect(mockFrom).toHaveBeenNthCalledWith(2, 'reports');
      expect(fallbackInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          listing_id: null,
          reason: '[STORY] Inappropriate',
          details: 'Offensive clip (ref: story-7)',
        })
      );
    });

    it('catches unexpected thrown exceptions and returns a clean error result', async () => {
      mockFrom.mockImplementationOnce(() => {
        throw new Error('Unexpected outage');
      });

      const result = await submitContentReport({
        targetType: 'profile',
        targetId: 'seller-5',
        reason: 'Scam or fraud',
      });

      expect(result).toEqual({
        ok: false,
        error: 'Unexpected outage',
      });
    });
  });
});
