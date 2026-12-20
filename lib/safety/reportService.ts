import { supabase } from '../core/supabase';

export type ReportTargetType = 'listing' | 'story' | 'profile' | 'comment' | 'live';

export interface SubmitContentReportParams {
  targetType: ReportTargetType;
  targetId: string;
  targetSellerId?: string | null;
  reporterId?: string | null;
  reason: string;
  details?: string | null;
}

export const REPORT_REASONS: Array<{
  id: string;
  label: string;
  description: string;
}> = [
  {
    id: 'scam_fraud',
    label: 'Scam or fraud',
    description: 'Fake payment requests, advance-fee tricks, or misleading offers',
  },
  {
    id: 'counterfeit',
    label: 'Counterfeit or prohibited item',
    description: 'Fake goods, stolen property, or illegal products',
  },
  {
    id: 'inappropriate',
    label: 'Nudity, violence, or hate',
    description: 'Explicit imagery, harassment, or abusive behavior',
  },
  {
    id: 'spam',
    label: 'Spam or misleading listing',
    description: 'Repeated spam, wrong price bait, or irrelevant content',
  },
  {
    id: 'other',
    label: 'Something else',
    description: 'Other safety or community guideline violation',
  },
];

/**
 * Submits a user-generated content report across listings, stories, profiles,
 * comments, and live streams using normalized RLS-protected tables.
 */
export async function submitContentReport(
  params: SubmitContentReportParams
): Promise<{ ok: boolean; error?: string }> {
  const { targetType, targetId, targetSellerId = null, reporterId = null, reason, details = null } = params;
  const cleanReason = String(reason || '').trim();
  if (!targetId || !cleanReason) {
    return { ok: false, error: 'Please select a reason for your report.' };
  }

  const cleanDetails = details ? String(details).trim().slice(0, 600) : null;

  try {
    const { error: unifiedErr } = await supabase.from('content_reports').insert({
      target_type: targetType,
      target_id: String(targetId),
      target_seller_id: targetSellerId ? String(targetSellerId) : null,
      reporter_id: reporterId ? String(reporterId) : null,
      reason: cleanReason,
      details: cleanDetails,
    });

    if (!unifiedErr) {
      return { ok: true };
    }

    // Legacy fallback if older listing_reports / reports table is still primary
    if (targetType === 'listing') {
      const { error: listingErr } = await supabase.from('listing_reports').insert({
        listing_id: String(targetId),
        seller_id: targetSellerId ? String(targetSellerId) : null,
        reporter_id: reporterId ? String(reporterId) : null,
        reason: cleanReason,
        details: cleanDetails,
        created_at: new Date().toISOString(),
      });
      if (!listingErr) return { ok: true };
    }

    const { error: fallbackErr } = await supabase.from('reports').insert({
      listing_id: targetType === 'listing' ? String(targetId) : null,
      seller_id: targetSellerId ? String(targetSellerId) : null,
      reason: `[${targetType.toUpperCase()}] ${cleanReason}`,
      details: cleanDetails ? `${cleanDetails} (ref: ${targetId})` : `ref: ${targetId}`,
      created_at: new Date().toISOString(),
    });

    if (fallbackErr) {
      return { ok: false, error: unifiedErr.message || fallbackErr.message };
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not submit report. Please try again.' };
  }
}
