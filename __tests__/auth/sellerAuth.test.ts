import {
  deleteCurrentSellerAccount,
  normalizePhoneNumber,
  sendSellerOtp,
  verifySellerOtp,
} from '../../lib/auth/sellerAuth';
import { supabase } from '../../lib/core/supabase';

jest.mock('../../lib/core/supabase', () => ({
  supabase: {
    functions: {
      invoke: jest.fn(),
    },
    auth: {
      setSession: jest.fn(),
      getUser: jest.fn(),
    },
    from: jest.fn(),
  },
}));

jest.mock('../../lib/media/sellerStorage', () => ({
  uploadSellerAvatar: jest.fn(),
}));

const mockInvoke = supabase.functions.invoke as jest.Mock;
const mockSetSession = supabase.auth.setSession as jest.Mock;
const mockGetUser = supabase.auth.getUser as jest.Mock;

describe('Seller authentication flows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('normalizePhoneNumber', () => {
    it('formats local Tanzanian numbers starting with 0 into +255 format', () => {
      expect(normalizePhoneNumber('0712 345 678', '+255')).toEqual({
        clean: '255712345678',
        formatted: '+255712345678',
      });
    });

    it('keeps already-prefixed numbers without duplicating the country code', () => {
      expect(normalizePhoneNumber('+255712345678', '+255')).toEqual({
        clean: '255712345678',
        formatted: '+255712345678',
      });
      expect(normalizePhoneNumber('255712345678', '+255')).toEqual({
        clean: '255712345678',
        formatted: '+255712345678',
      });
    });

    it('supports other East African country codes like Kenya and Rwanda', () => {
      expect(normalizePhoneNumber('0712345678', '+254')).toEqual({
        clean: '254712345678',
        formatted: '+254712345678',
      });
      expect(normalizePhoneNumber('0781234567', '+250')).toEqual({
        clean: '250781234567',
        formatted: '+250781234567',
      });
    });
  });

  describe('sendSellerOtp', () => {
    it('rejects too-short phone numbers before calling the server', async () => {
      const result = await sendSellerOtp('0712', '+255');
      expect(result).toEqual({
        success: false,
        error: 'Please enter a valid mobile number.',
      });
      expect(mockInvoke).not.toHaveBeenCalled();
    });

    it('sends an OTP request through seller-otp-auth for valid numbers', async () => {
      mockInvoke.mockResolvedValueOnce({ data: { success: true }, error: null });

      const result = await sendSellerOtp('0712 345 678', '+255');

      expect(result).toEqual({ success: true });
      expect(mockInvoke).toHaveBeenCalledWith('seller-otp-auth', {
        body: {
          action: 'send',
          phone: '0712 345 678',
          countryCode: '+255',
        },
      });
    });

    it('returns a friendly offline message when the network fails', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: null,
        error: new Error('Network request failed'),
      });

      const result = await sendSellerOtp('0712345678', '+255');
      expect(result).toEqual({
        success: false,
        error: 'No internet connection — please check your network and try again.',
      });
    });

    it('extracts JSON error messages returned from the Edge Function', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: null,
        error: {
          message: 'Edge Function returned a non-2xx status code',
          context: {
            status: 429,
            clone: () => ({
              text: async () => JSON.stringify({ error: 'Please wait 45 seconds before requesting another code.' }),
            }),
          },
        },
      });

      const result = await sendSellerOtp('0712345678', '+255');
      expect(result).toEqual({
        success: false,
        error: 'Please wait 45 seconds before requesting another code.',
      });
    });
  });

  describe('verifySellerOtp', () => {
    it('trims the OTP, saves the auth session, and returns seller details', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: {
          success: true,
          userId: 'user-1',
          phone: '+255712345678',
          seller: { id: 'seller-1', full_name: 'Amina Shop' },
          session: { access_token: 'acc-123', refresh_token: 'ref-456' },
        },
        error: null,
      });
      mockSetSession.mockResolvedValueOnce({ data: {}, error: null });

      const result = await verifySellerOtp('0712345678', ' 123456 ', '+255');

      expect(mockInvoke).toHaveBeenCalledWith('seller-otp-auth', {
        body: {
          action: 'verify',
          phone: '0712345678',
          otp: '123456',
          countryCode: '+255',
        },
      });
      expect(mockSetSession).toHaveBeenCalledWith({
        access_token: 'acc-123',
        refresh_token: 'ref-456',
      });
      expect(result).toEqual({
        success: true,
        seller: { id: 'seller-1', full_name: 'Amina Shop' },
        phone: '+255712345678',
        userId: 'user-1',
      });
    });

    it('returns a clean failure message when OTP verification is rejected', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: { success: false, error: 'Invalid or expired code' },
        error: null,
      });

      const result = await verifySellerOtp('0712345678', '000000', '+255');
      expect(result).toEqual({
        success: false,
        error: 'Invalid or expired code',
      });
      expect(mockSetSession).not.toHaveBeenCalled();
    });
  });

  describe('deleteCurrentSellerAccount', () => {
    it('calls the delete-account function with POST and returns success', async () => {
      mockInvoke.mockResolvedValueOnce({ data: { success: true }, error: null });

      const result = await deleteCurrentSellerAccount();
      expect(mockInvoke).toHaveBeenCalledWith('delete-account', { method: 'POST' });
      expect(result).toEqual({ success: true });
    });

    it('surfaces server errors when account deletion fails', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: { success: false, error: 'Session expired' },
        error: null,
      });

      const result = await deleteCurrentSellerAccount();
      expect(result).toEqual({
        success: false,
        error: 'Session expired',
      });
    });

    it('replaces raw Edge Function send failure with friendly copy when user still exists', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: null,
        error: new Error('Failed to send a request to the Edge Function'),
      });
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: 'u-still-here' } },
        error: null,
      });

      const result = await deleteCurrentSellerAccount();
      expect(result).toEqual({
        success: false,
        error: 'Could not reach the server. Please check your connection and try again.',
      });
    });

    it('returns success when Edge Function request drops but user was already deleted on server', async () => {
      mockInvoke.mockResolvedValueOnce({
        data: null,
        error: new Error('Failed to send a request to the Edge Function'),
      });
      mockGetUser.mockResolvedValueOnce({
        data: { user: null },
        error: { status: 403, message: 'User not found' },
      });

      const result = await deleteCurrentSellerAccount();
      expect(result).toEqual({ success: true });
    });
  });
});
