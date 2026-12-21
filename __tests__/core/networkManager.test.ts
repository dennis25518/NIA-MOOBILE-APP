import {
  getFriendlyErrorMessage,
  isNetworkError,
  networkMonitor,
  resilientFetch,
} from '../../lib/core/networkManager';

describe('Network resilience and offline detection', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    networkMonitor.reportOnline();
  });

  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = originalFetch;
    networkMonitor.reportOnline();
  });

  describe('isNetworkError', () => {
    it('identifies common network, DNS, timeout, and abort errors', () => {
      const abortErr = new Error('aborted');
      abortErr.name = 'AbortError';

      expect(isNetworkError(abortErr)).toBe(true);
      expect(isNetworkError(new Error('Network request failed'))).toBe(true);
      expect(isNetworkError(new Error('getaddrinfo ENOTFOUND example.com'))).toBe(true);
      expect(isNetworkError(new Error('Request timed out'))).toBe(true);
      expect(isNetworkError(new Error('Device is offline'))).toBe(true);
    });

    it('returns false for regular application errors', () => {
      expect(isNetworkError(new Error('Invalid OTP code'))).toBe(false);
      expect(isNetworkError(new Error('Permission denied'))).toBe(false);
      expect(isNetworkError(null)).toBe(false);
    });
  });

  describe('getFriendlyErrorMessage', () => {
    it('returns a clear offline message for network errors', () => {
      expect(getFriendlyErrorMessage(new Error('Network request failed'))).toBe(
        'No internet connection — please check your network and try again.'
      );
    });

    it('preserves normal error messages and falls back when empty', () => {
      expect(getFriendlyErrorMessage(new Error('Listing not found'))).toBe('Listing not found');
      expect(getFriendlyErrorMessage('', 'Default fallback')).toBe('Default fallback');
      expect(getFriendlyErrorMessage(null, 'Default fallback')).toBe('Default fallback');
    });
  });

  describe('networkMonitor', () => {
    it('notifies subscribers on online/offline transitions and stops after unsubscribe', () => {
      const listener = jest.fn();
      const unsubscribe = networkMonitor.subscribe(listener);

      expect(listener).toHaveBeenLastCalledWith(true);

      networkMonitor.reportOffline();
      expect(networkMonitor.getIsOnline()).toBe(false);
      expect(listener).toHaveBeenLastCalledWith(false);

      networkMonitor.reportOnline();
      expect(networkMonitor.getIsOnline()).toBe(true);
      expect(listener).toHaveBeenLastCalledWith(true);

      const callsBeforeUnsub = listener.mock.calls.length;
      unsubscribe();
      networkMonitor.reportOffline();
      expect(listener.mock.calls.length).toBe(callsBeforeUnsub);
    });
  });

  describe('resilientFetch', () => {
    it('retries once after a transient network error and marks online on recovery', async () => {
      const mockResponse = { ok: true, status: 200 } as Response;
      globalThis.fetch = jest
        .fn()
        .mockRejectedValueOnce(new Error('Network request failed'))
        .mockResolvedValueOnce(mockResponse);

      networkMonitor.reportOffline();
      const promise = resilientFetch('https://example.com/api');

      await jest.advanceTimersByTimeAsync(700);
      const res = await promise;

      expect(res).toBe(mockResponse);
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
      expect(networkMonitor.getIsOnline()).toBe(true);
    });

    it('marks the app offline and rethrows when both attempts hit a network error', async () => {
      globalThis.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));

      const promise = resilientFetch('https://example.com/api');
      const expectation = expect(promise).rejects.toThrow('Network request failed');

      await jest.advanceTimersByTimeAsync(700);
      await expectation;

      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
      expect(networkMonitor.getIsOnline()).toBe(false);
    });

    it('does not retry non-network errors', async () => {
      globalThis.fetch = jest.fn().mockRejectedValueOnce(new Error('Invalid JSON payload'));

      await expect(resilientFetch('https://example.com/api')).rejects.toThrow(
        'Invalid JSON payload'
      );
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });

    it('does not retry delete-account and does not mark offline on Edge Function abort', async () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      globalThis.fetch = jest.fn().mockRejectedValueOnce(abortErr);

      networkMonitor.reportOnline();
      await expect(
        resilientFetch('https://eoifowuzoskxbsjejqek.supabase.co/functions/v1/delete-account', {
          method: 'POST',
        })
      ).rejects.toThrow('The operation was aborted.');

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      expect(networkMonitor.getIsOnline()).toBe(true);
    });
  });
});
