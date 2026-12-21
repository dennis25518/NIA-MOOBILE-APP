import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/core/supabase';
import { clearBlockCache } from '../lib/auth/blockService';
import {
  AccountSwitchResult,
  clearDeletedAccountLocalData,
  getSavedAccounts,
  pruneDeletedSavedAccounts,
  removeSavedAccount,
  SavedAccountEntry,
  subscribeToSavedAccounts,
  switchToNextLiveAccount,
  switchToSavedAccount,
  syncCurrentSessionToVault,
  updateSavedAccountProfile,
  updateSavedAccountTokens,
  upsertSavedAccount,
} from '../lib/auth/accountVault';
import {
  NotificationTapPayload,
  registerDevicePushTokensForAccounts,
} from '../lib/notifications/pushService';
import { BootSplashView } from '../components/common/BootSplashView';
import { SellerOnboardingScreen } from '../components/onboarding/SellerOnboardingScreen';
import { SellerDashboard } from '../components/dashboard/SellerDashboard';
import { VoiceCallProvider } from '../lib/calls/voiceCallContext';
import { PresenceProvider } from '../lib/presence/presenceContext';
import { setLoggerUser } from '../lib/core/logger';

const ONBOARDING_SEEN_KEY = '@nia_has_seen_onboarding_v1';

export default function IndexRoute() {
  const [booting, setBooting] = useState(true);
  const [activeSeller, setActiveSeller] = useState<any>(null);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>([]);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [addAccountIntent, setAddAccountIntent] = useState<'existing' | 'create'>('existing');
  const [addAccountPrefillPhone, setAddAccountPrefillPhone] = useState<string | null>(null);
  const [pendingNotificationPayload, setPendingNotificationPayload] =
    useState<NotificationTapPayload | null>(null);
  const [accountDeletedNotice, setAccountDeletedNotice] = useState<{
    deletedName: string;
    switchedToName: string;
  } | null>(null);

  const isSwitchingAccountRef = useRef(false);
  const isAddingAccountRef = useRef(false);
  const activeSellerRef = useRef<any>(null);
  activeSellerRef.current = activeSeller;

  useEffect(() => {
    setLoggerUser(activeSeller);
  }, [activeSeller?.id, activeSeller?.full_name]);

  const checkInitialSession = async () => {
    try {
      const [seenFlag, sessionRes, vaultAccounts] = await Promise.all([
        AsyncStorage.getItem(ONBOARDING_SEEN_KEY),
        supabase.auth.getSession(),
        getSavedAccounts(),
      ]);

      setSavedAccounts(vaultAccounts);

      if (seenFlag === 'true') {
        setHasSeenOnboarding(true);
      }

      const session = sessionRes?.data?.session;
      if (session?.user) {
        const { data: seller } = await supabase
          .from('sellers')
          .select('*')
          .eq('id', session.user.id)
          .maybeSingle();

        if (seller && seller.full_name && seller.onboarding_completed !== false) {
          const updatedVault = await upsertSavedAccount({
            seller,
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
          });
          setSavedAccounts(updatedVault);
          setActiveSeller(seller);
          setHasSeenOnboarding(true);
          AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
          void registerDevicePushTokensForAccounts(updatedVault.map((a) => a.userId));
          void pruneDeletedSavedAccounts();
          return;
        }
      }

      if (vaultAccounts.length > 0) {
        isSwitchingAccountRef.current = true;
        try {
          const liveAccounts = await pruneDeletedSavedAccounts();
          for (const entry of liveAccounts) {
            const res = await switchToSavedAccount(entry.userId);
            if (res.success && res.seller) {
              setActiveSeller(res.seller);
              setHasSeenOnboarding(true);
              AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
              const latest = await getSavedAccounts();
              setSavedAccounts(latest);
              void registerDevicePushTokensForAccounts(latest.map((a) => a.userId));
              break;
            }
          }
        } finally {
          isSwitchingAccountRef.current = false;
        }
      }
    } catch (err) {
      console.warn('[boot] Session check note:', err);
    } finally {
      setTimeout(() => {
        setBooting(false);
      }, 2500);
    }
  };

  useEffect(() => {
    const unsubscribeVault = subscribeToSavedAccounts((accounts) => {
      setSavedAccounts(accounts);
    });
    checkInitialSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
        session?.user?.id &&
        session.access_token &&
        session.refresh_token
      ) {
        void updateSavedAccountTokens(
          session.user.id,
          session.access_token,
          session.refresh_token
        );
      }

      if (event === 'SIGNED_OUT' || !session) {
        if (!isSwitchingAccountRef.current && !isAddingAccountRef.current) {
          isSwitchingAccountRef.current = true;
          try {
            const leavingId = activeSellerRef.current?.id
              ? String(activeSellerRef.current.id)
              : '';
            const nextLive = await switchToNextLiveAccount(leavingId);
            if (nextLive?.seller) {
              setSavedAccounts(nextLive.remainingAccounts);
              void registerDevicePushTokensForAccounts(
                nextLive.remainingAccounts.map((a) => a.userId)
              );
              setActiveSeller(nextLive.seller);
            } else {
              setActiveSeller(null);
            }
          } finally {
            isSwitchingAccountRef.current = false;
          }
        }
      }
    });

    return () => {
      unsubscribeVault();
      subscription?.unsubscribe();
    };
  }, []);

  const handleSwitchAccount = useCallback(
    async (
      targetUserId: string,
      pendingPayload?: NotificationTapPayload
    ): Promise<AccountSwitchResult> => {
      const uid = String(targetUserId || '').trim();
      if (!uid) {
        return { success: false, error: 'Missing account ID.' };
      }

      if (uid === String(activeSellerRef.current?.id || '')) {
        if (pendingPayload) {
          setPendingNotificationPayload(pendingPayload);
        }
        return { success: true, seller: activeSellerRef.current };
      }

      isSwitchingAccountRef.current = true;
      try {
        await syncCurrentSessionToVault(activeSellerRef.current);
        clearBlockCache();
        const res = await switchToSavedAccount(uid);
        if (res.success && res.seller) {
          if (pendingPayload) {
            setPendingNotificationPayload(pendingPayload);
          }
          setActiveSeller(res.seller);
          const all = await getSavedAccounts();
          void registerDevicePushTokensForAccounts(all.map((a) => a.userId));
        }
        return res;
      } finally {
        isSwitchingAccountRef.current = false;
      }
    },
    []
  );

  const handleStartAddAccount = useCallback(
    async (options?: { intent?: 'existing' | 'create'; prefillPhone?: string | null }) => {
      await syncCurrentSessionToVault(activeSellerRef.current);
      setAddAccountIntent(options?.intent === 'create' ? 'create' : 'existing');
      setAddAccountPrefillPhone(options?.prefillPhone || null);
      isAddingAccountRef.current = true;
      setIsAddingAccount(true);
    },
    []
  );

  const handleCancelAddAccount = useCallback(async () => {
    const currentId = activeSellerRef.current?.id ? String(activeSellerRef.current.id) : '';
    if (currentId) {
      try {
        const accounts = await getSavedAccounts();
        const prev = accounts.find((a) => a.userId === currentId);
        if (prev) {
          await supabase.auth.setSession({
            access_token: prev.accessToken,
            refresh_token: prev.refreshToken,
          });
        }
      } catch {}
    }
    isAddingAccountRef.current = false;
    setIsAddingAccount(false);
    setAddAccountPrefillPhone(null);
  }, []);

  const handleSignOut = useCallback(async () => {
    setHasSeenOnboarding(true);
    AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
    isSwitchingAccountRef.current = true;

    try {
      const leavingId = activeSellerRef.current?.id
        ? String(activeSellerRef.current.id)
        : '';
      const remaining = leavingId
        ? await removeSavedAccount(leavingId)
        : await getSavedAccounts();

      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn('Sign out error:', e);
      }

      clearBlockCache();

      for (const acc of remaining) {
        const res = await switchToSavedAccount(acc.userId);
        if (res.success && res.seller) {
          setActiveSeller(res.seller);
          return;
        }
      }

      setActiveSeller(null);
    } finally {
      isSwitchingAccountRef.current = false;
    }
  }, []);

  const handleAccountDeleted = useCallback(
    async (deletedUserId: string, deletedAccountName?: string) => {
      const uid = String(deletedUserId || activeSellerRef.current?.id || '').trim();
      const deletedName = deletedAccountName?.trim() || 'Your account';
      setHasSeenOnboarding(true);
      AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
      isSwitchingAccountRef.current = true;

      try {
        if (uid) {
          await clearDeletedAccountLocalData(uid);
        }

        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch (e) {
          console.warn('Local sign out after delete warning:', e);
        }

        clearBlockCache();

        const nextLive = await switchToNextLiveAccount(uid);
        if (nextLive?.seller) {
          setSavedAccounts(nextLive.remainingAccounts);
          void registerDevicePushTokensForAccounts(
            nextLive.remainingAccounts.map((a) => a.userId)
          );
          setAccountDeletedNotice({
            deletedName,
            switchedToName: nextLive.seller.full_name || 'your other account',
          });
          setActiveSeller(nextLive.seller);
          return;
        }

        setSavedAccounts(await getSavedAccounts());
        setActiveSeller(null);
        Alert.alert(
          'Account deleted',
          `${deletedName} and its listings have been permanently deleted.`
        );
      } finally {
        isSwitchingAccountRef.current = false;
      }
    },
    []
  );

  const handleProfileUpdatedInVault = useCallback((updatedSeller: any) => {
    if (updatedSeller) {
      void updateSavedAccountProfile(updatedSeller);
    }
  }, []);

  if (booting) {
    return <BootSplashView />;
  }

  if (isAddingAccount && activeSeller) {
    return (
      <SellerOnboardingScreen
        initialView="phone"
        isAddAccountMode={true}
        addAccountIntent={addAccountIntent}
        prefillPhone={addAccountPrefillPhone}
        onCancel={() => {
          void handleCancelAddAccount();
        }}
        onAuthenticated={async (newSeller) => {
          isSwitchingAccountRef.current = true;
          try {
            const { data } = await supabase.auth.getSession();
            if (data?.session?.access_token && data?.session?.refresh_token) {
              const updated = await upsertSavedAccount({
                seller: newSeller,
                accessToken: data.session.access_token,
                refreshToken: data.session.refresh_token,
              });
              void registerDevicePushTokensForAccounts(updated.map((a) => a.userId));
            }
            clearBlockCache();
            isAddingAccountRef.current = false;
            setIsAddingAccount(false);
            setAddAccountPrefillPhone(null);
            setHasSeenOnboarding(true);
            AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
            setActiveSeller(newSeller);
          } finally {
            isSwitchingAccountRef.current = false;
          }
        }}
      />
    );
  }

  if (activeSeller) {
    return (
      <PresenceProvider key={activeSeller.id} currentSeller={activeSeller}>
        <VoiceCallProvider key={activeSeller.id} currentSeller={activeSeller}>
          <SellerDashboard
            key={activeSeller.id}
            seller={activeSeller}
            onSignOut={handleSignOut}
            onAccountDeleted={handleAccountDeleted}
            accountDeletedNotice={accountDeletedNotice}
            onDismissAccountDeletedNotice={() => setAccountDeletedNotice(null)}
            savedAccounts={savedAccounts}
            onSwitchAccount={handleSwitchAccount}
            onStartAddAccount={(options) => {
              void handleStartAddAccount(options);
            }}
            initialNotificationPayload={pendingNotificationPayload}
            onConsumeInitialNotification={() => setPendingNotificationPayload(null)}
            onProfileUpdatedInVault={handleProfileUpdatedInVault}
          />
        </VoiceCallProvider>
      </PresenceProvider>
    );
  }

  return (
    <SellerOnboardingScreen
      initialView={hasSeenOnboarding ? 'phone' : 'onboarding'}
      onAuthenticated={async (seller) => {
        setHasSeenOnboarding(true);
        AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
        try {
          const { data } = await supabase.auth.getSession();
          if (data?.session?.access_token && data?.session?.refresh_token) {
            const updated = await upsertSavedAccount({
              seller,
              accessToken: data.session.access_token,
              refreshToken: data.session.refresh_token,
            });
            void registerDevicePushTokensForAccounts(updated.map((a) => a.userId));
          }
        } catch {}
        setActiveSeller(seller);
      }}
    />
  );
}
