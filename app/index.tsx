import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/core/supabase';
import { BootSplashView } from '../components/common/BootSplashView';
import { SellerOnboardingScreen } from '../components/onboarding/SellerOnboardingScreen';
import { SellerDashboard } from '../components/dashboard/SellerDashboard';

const ONBOARDING_SEEN_KEY = '@nia_has_seen_onboarding_v1';

export default function IndexRoute() {
  const [booting, setBooting] = useState(true);
  const [activeSeller, setActiveSeller] = useState<any>(null);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);

  const checkInitialSession = async () => {
    try {
      const [seenFlag, sessionRes] = await Promise.all([
        AsyncStorage.getItem(ONBOARDING_SEEN_KEY),
        supabase.auth.getSession(),
      ]);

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
          setActiveSeller(seller);
          setHasSeenOnboarding(true);
          AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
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
    checkInitialSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        setActiveSeller(null);
      }
    });

    return () => subscription?.unsubscribe();
  }, []);

  const handleSignOut = async () => {
    setHasSeenOnboarding(true);
    AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn('Sign out error:', e);
    }
    setActiveSeller(null);
  };

  if (booting) {
    return <BootSplashView />;
  }

  if (activeSeller) {
    return <SellerDashboard seller={activeSeller} onSignOut={handleSignOut} />;
  }

  return (
    <SellerOnboardingScreen
      initialView={hasSeenOnboarding ? 'phone' : 'onboarding'}
      onAuthenticated={(seller) => {
        setHasSeenOnboarding(true);
        AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
        setActiveSeller(seller);
      }}
    />
  );
}
