import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, useNavigationContainerRef } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import * as Sentry from '@sentry/react-native';
import { AssetPreloader } from '../components/common/AssetPreloader';
import { AppUpdateManager } from '../components/common/AppUpdateManager';
import { NetworkStatusBanner } from '../components/common/NetworkStatusBanner';
import { AppErrorBoundary } from '../components/common/AppErrorBoundary';
import { ThemeProvider, useTheme } from '../lib/core/themeContext';

const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: Platform.OS !== 'web',
});

const SENTRY_DSN =
  process.env.EXPO_PUBLIC_SENTRY_DSN ||
  'https://b65ebeda295a21d21054a8c61aa53dcd@o4511015657865216.ingest.us.sentry.io/4512619596873728';

Sentry.init({
  dsn: SENTRY_DSN,
  environment: __DEV__ ? 'development' : 'production',
  sendDefaultPii: false,
  enableLogs: true,
  tracesSampleRate: __DEV__ ? 1.0 : 0.1,
  profilesSampleRate: __DEV__ ? 1.0 : 0.1,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  integrations: [
    ...(Platform.OS !== 'web' ? [Sentry.mobileReplayIntegration()] : []),
    navigationIntegration,
  ],
});

function RootLayoutContent() {
  const { colors } = useTheme();
  const ref = useNavigationContainerRef();

  useEffect(() => {
    if (ref) {
      navigationIntegration.registerNavigationContainer(ref);
    }
  }, [ref]);

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style={colors.statusBar} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="index" />
        </Stack>

        <NetworkStatusBanner />
        <AssetPreloader />
        <AppUpdateManager />
      </View>
    </SafeAreaProvider>
  );
}

function RootLayout() {
  return (
    <AppErrorBoundary>
      <KeyboardProvider>
        <ThemeProvider>
          <RootLayoutContent />
        </ThemeProvider>
      </KeyboardProvider>
    </AppErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);
