import React, { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const INITIAL_DELAY_MS = 4000;

/**
 * Silently checks and pre-fetches EAS OTA updates in the background
 * without interrupting active feed playback, uploads, or drafts.
 * Fetched updates apply cleanly on the next cold start.
 */
export const AppUpdateManager: React.FC = () => {
  const isCheckingRef = useRef(false);
  const lastCheckAtRef = useRef(0);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    let cancelled = false;

    const runSilentCheck = async (force = false) => {
      const now = Date.now();
      if (isCheckingRef.current) return;
      if (!force && now - lastCheckAtRef.current < CHECK_INTERVAL_MS) return;

      isCheckingRef.current = true;
      lastCheckAtRef.current = now;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!cancelled && result.isAvailable) {
          await Updates.fetchUpdateAsync();
        }
      } catch {
        // Offline or unreachable — fail silently and retry on next resume
      } finally {
        isCheckingRef.current = false;
      }
    };

    const initialTimer = setTimeout(() => {
      if (!cancelled) {
        void runSilentCheck(true);
      }
    }, INITIAL_DELAY_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && !cancelled) {
        void runSilentCheck(false);
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      appStateSub.remove();
    };
  }, []);

  return null;
};
