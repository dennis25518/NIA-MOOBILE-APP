/**
 * NIA MOBILE — Global App-Wide Network Resilience Layer
 * 1. resilientFetch: Automatic retry + timeout protection for all Supabase requests.
 * 2. networkMonitor: Lightweight online/offline state bus powering the global banner.
 * 3. getFriendlyErrorMessage: Translates raw DNS/fetch errors into clear human copy.
 */

import { useEffect, useState } from 'react';

type NetworkListener = (isOnline: boolean) => void;

const SUPABASE_HEALTH_URL =
  (process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://eoifowuzoskxbsjejqek.supabase.co') +
  '/rest/v1/';

export function isNetworkError(err: any): boolean {
  if (!err) return false;
  if (err?.name === 'AbortError') return true;
  const raw = `${err?.message || ''} ${err?.details || ''} ${String(err)}`.toLowerCase();
  return (
    raw.includes('fetch failed') ||
    raw.includes('network request failed') ||
    raw.includes('failed to fetch') ||
    raw.includes('hostname could not be found') ||
    raw.includes('enotfound') ||
    raw.includes('econn') ||
    raw.includes('timed out') ||
    raw.includes('timeout') ||
    raw.includes('offline') ||
    raw.includes('no internet')
  );
}

export function getFriendlyErrorMessage(
  err: any,
  fallback: string = 'Something went wrong. Please try again.'
): string {
  if (isNetworkError(err)) {
    return 'No internet connection — please check your network and try again.';
  }
  const msg = typeof err === 'string' ? err : err?.message;
  if (msg && typeof msg === 'string' && msg.trim().length > 0) {
    return msg;
  }
  return fallback;
}

class NetworkMonitor {
  private isOnline = true;
  private listeners = new Set<NetworkListener>();

  public getIsOnline(): boolean {
    return this.isOnline;
  }

  public subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    listener(this.isOnline);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public reportOnline() {
    if (!this.isOnline) {
      this.isOnline = true;
      this.emit();
    }
  }

  public reportOffline() {
    if (this.isOnline) {
      this.isOnline = false;
      this.emit();
    }
  }

  private emit() {
    this.listeners.forEach((fn) => {
      try {
        fn(this.isOnline);
      } catch {}
    });
  }

  /**
   * Lightweight connectivity probe used only while offline to detect recovery.
   */
  public async checkConnectivity(): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      await fetch(SUPABASE_HEALTH_URL, {
        method: 'HEAD',
        signal: controller.signal,
      });
      this.reportOnline();
      return true;
    } catch {
      this.reportOffline();
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const networkMonitor = new NetworkMonitor();

export function useNetworkOnline(): boolean {
  const [isOnline, setIsOnline] = useState(() => networkMonitor.getIsOnline());

  useEffect(() => {
    return networkMonitor.subscribe(setIsOnline);
  }, []);

  return isOnline;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  // If caller already supplied an AbortSignal, respect it directly
  if (init?.signal) {
    return fetch(input, init);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Global resilient fetch wrapper plugged into Supabase clients.
 * - 12s timeout protection per attempt (prevents infinite spinners on bad 3G/4G)
 * - Automatic 1-time retry after 650ms on transient network/DNS failures
 * - Syncs real-time status with networkMonitor for the global offline banner
 */
export async function resilientFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : String((input as any)?.url || '');
  const isEdgeFunction = urlStr.includes('/functions/v1/');
  const isNonIdempotentDelete = urlStr.includes('/functions/v1/delete-account');
  const maxRetries = isNonIdempotentDelete ? 0 : 1;
  const timeoutMs = isEdgeFunction ? 30000 : 12000;

  let lastError: any;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetchWithTimeout(input, init, timeoutMs);
      networkMonitor.reportOnline();
      return response;
    } catch (err: any) {
      lastError = err;
      const transient = isNetworkError(err);

      if (transient && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 650));
        continue;
      }

      const isEdgeTimeout = isEdgeFunction && err?.name === 'AbortError';
      if (transient && !isEdgeTimeout) {
        networkMonitor.reportOffline();
      }
      throw err;
    }
  }

  throw lastError;
}
