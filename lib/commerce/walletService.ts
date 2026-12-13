import { supabase } from '../core/supabase';

export type WalletTxType = 'topup' | 'boost' | 'verification' | 'refund' | 'bonus';

export interface WalletTransaction {
  id: string;
  seller_id: string;
  type: WalletTxType;
  title: string;
  coins_delta: number;
  balance_after: number;
  amount_tzs?: number | null;
  reference_id?: string | null;
  metadata?: Record<string, any> | null;
  created_at: string;
}

export interface PaymentOrder {
  id: string;
  seller_id: string;
  reference: string;
  provider: string;
  phone: string;
  amount_tzs: number;
  coins_to_credit: number;
  abliner_transaction_id?: string | null;
  status: 'pending' | 'completed' | 'failed' | 'expired';
  failure_reason?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface InitiateDepositResult {
  ok: boolean;
  orderId?: string;
  reference?: string;
  amountTzs?: number;
  coinsToCredit?: number;
  phone?: string;
  provider?: string;
  status?: 'pending';
  error?: string;
}

/**
 * Formats an ISO timestamp into a clean human-readable date for Wallet History.
 */
export function formatWalletTxDate(isoDate: string): string {
  if (!isoDate) return '';
  try {
    const d = new Date(isoDate);
    const now = new Date();
    const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

    const isSameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isSameDay) return `Today, ${timeStr}`;

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      d.getFullYear() === yesterday.getFullYear() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getDate() === yesterday.getDate();
    if (isYesterday) return `Yesterday, ${timeStr}`;

    const dayMonth = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${dayMonth}, ${timeStr}`;
  } catch {
    return '';
  }
}

/**
 * Fetches the seller's real live coin balance and wallet ledger from Supabase.
 */
export async function fetchWalletState(sellerId: string): Promise<{
  coinsBalance: number;
  transactions: WalletTransaction[];
}> {
  if (!sellerId) {
    return { coinsBalance: 0, transactions: [] };
  }

  try {
    const [sellerRes, txRes] = await Promise.all([
      supabase
        .from('sellers')
        .select('coins_balance')
        .eq('id', sellerId)
        .maybeSingle(),
      supabase
        .from('wallet_transactions')
        .select('*')
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    const coinsBalance = Number(sellerRes.data?.coins_balance ?? 0);
    const transactions = (!txRes.error && Array.isArray(txRes.data)
      ? txRes.data
      : []) as WalletTransaction[];

    return { coinsBalance, transactions };
  } catch (err) {
    console.warn('[walletService] fetchWalletState error:', err);
    return { coinsBalance: 0, transactions: [] };
  }
}

/**
 * Invokes the Supabase Edge Function `abliner-initiate-deposit` to push a real
 * Mobile Money USSD PIN prompt to the user's phone via Abliner API.
 */
export async function initiateMobileMoneyDeposit(params: {
  sellerId: string;
  amountTzs: number;
  phone: string;
  provider: string;
}): Promise<InitiateDepositResult> {
  try {
    const { data, error } = await supabase.functions.invoke('abliner-initiate-deposit', {
      body: {
        sellerId: params.sellerId,
        amountTzs: params.amountTzs,
        phone: params.phone,
        provider: params.provider,
      },
    });

    if (error) {
      let msg = error.message || 'Could not initiate mobile money payment.';
      try {
        const ctxBody = await (error as any)?.context?.json?.();
        if (ctxBody?.error) msg = ctxBody.error;
      } catch {
        // ignore JSON parse errors
      }
      return { ok: false, error: msg };
    }

    if (!data?.ok) {
      return {
        ok: false,
        error: data?.error || 'Payment request was declined by the gateway.',
      };
    }

    return data as InitiateDepositResult;
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error while connecting to payment service.',
    };
  }
}

/**
 * Fetches the latest status of a payment_orders row (used for polling / manual check).
 */
export async function fetchPaymentOrderById(orderId: string): Promise<PaymentOrder | null> {
  if (!orderId) return null;
  try {
    const { data, error } = await supabase
      .from('payment_orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (error || !data) return null;
    return data as PaymentOrder;
  } catch {
    return null;
  }
}

/**
 * Subscribes to live status changes on a specific payment_orders row via Supabase Realtime.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeToPaymentOrder(
  orderId: string,
  onUpdate: (order: PaymentOrder) => void
): () => void {
  const channel = supabase
    .channel(`payment_order_${orderId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'payment_orders',
        filter: `id=eq.${orderId}`,
      },
      (payload) => {
        if (payload.new) {
          onUpdate(payload.new as PaymentOrder);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Atomically deducts coins and activates a listing boost on the server via Postgres RPC.
 */
export async function spendCoinsForBoost(params: {
  sellerId: string;
  listingId: string;
  coins: number;
  durationDays: number;
  planTitle: string;
}): Promise<{
  ok: boolean;
  newBalance?: number;
  boostExpiresAt?: string;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('spend_coins_for_boost', {
      p_seller_id: params.sellerId,
      p_listing_id: String(params.listingId),
      p_coins: params.coins,
      p_duration_days: params.durationDays,
      p_plan_title: params.planTitle,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    if (!data?.ok) {
      return {
        ok: false,
        error:
          data?.error === 'insufficient_balance'
            ? 'Insufficient Nia Coins. Please recharge your wallet.'
            : data?.error || 'Could not activate boost.',
      };
    }

    return {
      ok: true,
      newBalance: Number(data.new_balance ?? 0),
      boostExpiresAt: data.boost_expires_at,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not activate boost.' };
  }
}

/**
 * Uploads the mandatory verification selfie photo to Supabase Storage at:
 *   NIA-ASSETS / seller_profiles/seller-verification-proof/<sellerId>-<ts>.jpg
 */
export async function uploadVerificationSelfie(
  sellerId: string,
  localUri: string
): Promise<{ ok: boolean; publicUrl?: string; error?: string }> {
  if (!sellerId || !localUri) {
    return { ok: false, error: 'Selfie image is required.' };
  }

  if (localUri.startsWith('http://') || localUri.startsWith('https://')) {
    return { ok: true, publicUrl: localUri };
  }

  try {
    const response = await fetch(localUri);
    const arrayBuffer = await response.arrayBuffer();
    const extMatch = localUri.split('?')[0].match(/\.([a-zA-Z0-9]+)$/);
    const ext = (extMatch?.[1] || 'jpg').toLowerCase();
    const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const filePath = `seller_profiles/seller-verification-proof/${sellerId}-${Date.now()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from('NIA-ASSETS')
      .upload(filePath, arrayBuffer, {
        contentType,
        upsert: true,
      });

    if (uploadErr) {
      return { ok: false, error: uploadErr.message || 'Could not upload verification selfie.' };
    }

    const { data: pubData } = supabase.storage.from('NIA-ASSETS').getPublicUrl(filePath);
    if (!pubData?.publicUrl) {
      return { ok: false, error: 'Could not resolve uploaded selfie URL.' };
    }

    return { ok: true, publicUrl: pubData.publicUrl };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to upload selfie photo.' };
  }
}

/**
 * Atomically deducts coins, records the mandatory selfie proof + NIDA details,
 * logs the verification receipt in wallet_transactions, and sets verification_status.
 */
export async function spendCoinsForVerification(params: {
  sellerId: string;
  coins: number;
  duration: string;
  fullName: string;
  phone: string;
  nidaNumber: string;
  location: string;
  selfieUrl: string;
  autoApprove?: boolean;
}): Promise<{
  ok: boolean;
  newBalance?: number;
  verificationStatus?: string;
  paymentRef?: string;
  expiresAt?: string;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('spend_coins_for_verification', {
      p_seller_id: params.sellerId,
      p_coins: params.coins,
      p_duration: params.duration,
      p_full_name: params.fullName,
      p_phone: params.phone,
      p_nida_number: params.nidaNumber,
      p_location: params.location,
      p_selfie_url: params.selfieUrl,
      p_auto_approve: Boolean(params.autoApprove),
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    if (!data?.ok) {
      return {
        ok: false,
        error:
          data?.error === 'insufficient_balance'
            ? 'Insufficient Nia Coins. Please recharge your wallet.'
            : data?.error === 'selfie_required'
            ? 'A live selfie photo is required for verification.'
            : data?.error || 'Verification payment failed.',
      };
    }

    return {
      ok: true,
      newBalance: Number(data.new_balance ?? 0),
      verificationStatus: data.verification_status,
      paymentRef: data.verification_payment_ref,
      expiresAt: data.verification_expires_at,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Verification payment failed.' };
  }
}
