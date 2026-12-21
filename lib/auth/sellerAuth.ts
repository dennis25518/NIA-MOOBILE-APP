import { supabase } from '../core/supabase';
import { uploadSellerAvatar } from '../media/sellerStorage';

export interface SendOtpResult {
  success: boolean;
  error?: string;
}

export interface VerifyOtpResult {
  success: boolean;
  seller?: any;
  phone?: string;
  userId?: string;
  error?: string;
}

export interface CountryConfig {
  id: string;
  name: string;
  code: string;
  flag: string;
  placeholder: string;
}

export const SUPPORTED_COUNTRIES: CountryConfig[] = [
  { id: 'tz', name: 'Tanzania', code: '+255', flag: '🇹🇿', placeholder: '0712 345 678' },
  { id: 'ke', name: 'Kenya', code: '+254', flag: '🇰🇪', placeholder: '0712 345 678' },
  { id: 'ug', name: 'Uganda', code: '+256', flag: '🇺🇬', placeholder: '0712 345 678' },
  { id: 'rw', name: 'Rwanda', code: '+250', flag: '🇷🇼', placeholder: '0781 234 567' },
  { id: 'bi', name: 'Burundi', code: '+257', flag: '🇧🇮', placeholder: '79 123 456' },
  { id: 'ng', name: 'Nigeria', code: '+234', flag: '🇳🇬', placeholder: '0801 234 5678' },
];

export function normalizePhoneNumber(raw: string, countryCode = '+255'): { clean: string; formatted: string } {
  let digits = String(raw || '').replace(/\D/g, '');
  const prefixDigits = countryCode.replace(/\D/g, '');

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

function isNetworkOrDnsError(err: any): boolean {
  const raw = `${err?.message || ''} ${err?.details || ''}`.toLowerCase();
  return (
    raw.includes('fetch failed') ||
    raw.includes('network request failed') ||
    raw.includes('hostname could not be found') ||
    raw.includes('enotfound') ||
    raw.includes('econn') ||
    raw.includes('timed out') ||
    raw.includes('timeout') ||
    raw.includes('offline') ||
    raw.includes('internet')
  );
}

async function extractFunctionErrorMessage(error: any, fallback: string): Promise<string> {
  try {
    const res = error?.context;
    if (res) {
      const text = await (res.clone ? res.clone().text() : res.text?.());
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed?.error) return String(parsed.error);
          if (parsed?.message) return String(parsed.message);
        } catch {
          return `${fallback} (HTTP ${res.status || '?'}: ${text.slice(0, 120)})`;
        }
      }
      if (res.status) {
        return `${fallback} (HTTP ${res.status})`;
      }
    }
  } catch {
    // ignore parse errors
  }
  return error?.message || fallback;
}

/**
 * Dispatches 6-digit OTP code securely via the seller-otp-auth Supabase Edge Function.
 */
export async function sendSellerOtp(phoneInput: string, countryCode = '+255'): Promise<SendOtpResult> {
  const { clean: cleanPhone } = normalizePhoneNumber(phoneInput, countryCode);

  if (!cleanPhone || cleanPhone.length < 9) {
    return {
      success: false,
      error: 'Please enter a valid mobile number.',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('seller-otp-auth', {
      body: {
        action: 'send',
        phone: phoneInput,
        countryCode,
      },
    });

    if (error) {
      if (isNetworkOrDnsError(error)) {
        return {
          success: false,
          error: 'No internet connection — please check your network and try again.',
        };
      }
      const msg = await extractFunctionErrorMessage(error, 'Failed to send OTP code');
      return { success: false, error: msg };
    }

    if (!data?.success) {
      return { success: false, error: data?.error || 'Failed to send OTP code' };
    }

    return { success: true };
  } catch (err: any) {
    if (isNetworkOrDnsError(err)) {
      return {
        success: false,
        error: 'No internet connection — please check your network and try again.',
      };
    }
    return { success: false, error: err?.message || 'Failed to send OTP code' };
  }
}

/**
 * Verifies 6-digit OTP code securely via seller-otp-auth Edge Function and hydrates Supabase Auth session.
 */
export async function verifySellerOtp(
  phoneInput: string,
  enteredOtp: string,
  countryCode = '+255'
): Promise<VerifyOtpResult> {
  try {
    const { data, error } = await supabase.functions.invoke('seller-otp-auth', {
      body: {
        action: 'verify',
        phone: phoneInput,
        otp: enteredOtp.trim(),
        countryCode,
      },
    });

    if (error) {
      if (isNetworkOrDnsError(error)) {
        return {
          success: false,
          error: 'No internet connection — please check your network and try again.',
        };
      }
      const msg = await extractFunctionErrorMessage(error, 'Verification failed.');
      return { success: false, error: msg };
    }

    if (!data?.success) {
      return { success: false, error: data?.error || 'Verification failed.' };
    }

    if (data?.session?.access_token && data?.session?.refresh_token) {
      await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
    }

    return {
      success: true,
      seller: data.seller ?? null,
      phone: data.phone,
      userId: data.userId,
    };
  } catch (err: any) {
    console.warn('[sellerAuth] verify exception:', err);
    if (isNetworkOrDnsError(err)) {
      return {
        success: false,
        error: 'No internet connection — please check your network and try again.',
      };
    }
    return { success: false, error: err?.message || 'Verification failed.' };
  }
}

/**
 * Creates or updates the authenticated seller profile record in the 'sellers' table (protected by RLS).
 */
export async function saveSellerProfile({
  userId,
  phone,
  fullName,
  location,
  avatarUrl,
  dateOfBirth,
  gender,
  onboardingCompleted = true,
  countryCode = '+255',
}: {
  userId: string;
  phone: string;
  fullName: string;
  location: string;
  avatarUrl?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  onboardingCompleted?: boolean;
  countryCode?: string;
}) {
  const { formatted: formattedPhone } = normalizePhoneNumber(phone, countryCode);

  try {
    // Upload local device avatar URI to Supabase Storage so it is publicly visible to all users
    let resolvedAvatarUrl: string | null = avatarUrl || null;
    if (resolvedAvatarUrl && !/^https?:\/\//i.test(resolvedAvatarUrl)) {
      const uploaded = await uploadSellerAvatar(resolvedAvatarUrl, userId);
      if (uploaded?.url) {
        resolvedAvatarUrl = uploaded.url;
      }
    }

    const updates: Record<string, any> = {
      id: userId,
      phone: formattedPhone,
      full_name: fullName.trim(),
      location: location.trim() || 'Dar es Salaam, Tanzania',
      avatar_url: resolvedAvatarUrl,
      date_of_birth: dateOfBirth || null,
      gender: gender || null,
      onboarding_completed: onboardingCompleted,
      is_verified: false,
      rating_score: 0.0,
      reviews_count: 0,
      plan_tier: 'free',
      price_per_post_tzs: 3000,
      price_per_boost_tzs: 10000,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('sellers')
      .upsert(updates)
      .select()
      .single();

    if (error) {
      throw error;
    }

    return { success: true, seller: data };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to save profile.' };
  }
}

async function wasAccountAlreadyDeletedOnServer(userId?: string): Promise<boolean> {
  try {
    const authUserRes = await supabase.auth.getUser?.();
    if (authUserRes?.error) {
      const status = Number((authUserRes.error as any)?.status || 0);
      const msg = String(authUserRes.error.message || '').toLowerCase();
      if (
        status === 403 ||
        status === 404 ||
        msg.includes('user not found') ||
        msg.includes('user_not_found') ||
        msg.includes('does not exist')
      ) {
        return true;
      }
    }
  } catch {}

  if (userId) {
    try {
      const query = supabase.from('sellers');
      if (query && typeof query.select === 'function') {
        const res = await query.select('id').eq('id', userId).maybeSingle();
        if (!res?.error && res?.data === null) {
          return true;
        }
      }
    } catch {}
  }

  return false;
}

/**
 * Permanently deletes the currently signed-in account and all associated profile/listing data.
 */
export async function deleteCurrentSellerAccount(): Promise<{
  success: boolean;
  error?: string;
}> {
  let currentUserId: string | undefined;
  let accessToken: string | undefined;
  try {
    try {
      const refreshed = await supabase.auth.refreshSession?.();
      accessToken = refreshed?.data?.session?.access_token;
      currentUserId = refreshed?.data?.session?.user?.id;
    } catch {}
    if (!accessToken || !currentUserId) {
      try {
        const current = await supabase.auth.getSession?.();
        if (!accessToken) accessToken = current?.data?.session?.access_token;
        if (!currentUserId) currentUserId = current?.data?.session?.user?.id;
      } catch {}
    }

    const invokeOptions: { method: 'POST'; headers?: Record<string, string> } = {
      method: 'POST',
    };
    if (accessToken) {
      invokeOptions.headers = { Authorization: `Bearer ${accessToken}` };
    }

    const { data, error } = await supabase.functions.invoke('delete-account', invokeOptions);

    if (error) {
      const rawMsg = String(error?.message || '').toLowerCase();
      const isTransportFailure =
        isNetworkOrDnsError(error) ||
        rawMsg.includes('failed to send a request to the edge function') ||
        rawMsg.includes('relay error');

      if (isTransportFailure) {
        if (await wasAccountAlreadyDeletedOnServer(currentUserId)) {
          return { success: true };
        }
        return {
          success: false,
          error: 'Could not reach the server. Please check your connection and try again.',
        };
      }
      const msg = await extractFunctionErrorMessage(
        error,
        'Could not delete account. Please try again.'
      );
      return { success: false, error: msg };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || 'Could not delete account. Please try again.',
      };
    }

    return { success: true };
  } catch (err: any) {
    const rawMsg = String(err?.message || '').toLowerCase();
    const isTransportFailure =
      isNetworkOrDnsError(err) ||
      rawMsg.includes('failed to send a request to the edge function') ||
      rawMsg.includes('relay error');

    if (isTransportFailure) {
      if (await wasAccountAlreadyDeletedOnServer(currentUserId)) {
        return { success: true };
      }
      return {
        success: false,
        error: 'Could not reach the server. Please check your connection and try again.',
      };
    }
    return {
      success: false,
      error: err?.message || 'Could not delete account. Please try again.',
    };
  }
}
