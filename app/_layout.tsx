import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { AssetPreloader } from '../components/common/AssetPreloader';
import { AppUpdateManager } from '../components/common/AppUpdateManager';
import { NetworkStatusBanner } from '../components/common/NetworkStatusBanner';
import { ThemeProvider, useTheme } from '../lib/core/themeContext';

function RootLayoutContent() {
  const { colors } = useTheme();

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

export default function RootLayout() {
  return (
    <KeyboardProvider>
      <ThemeProvider>
        <RootLayoutContent />
      </ThemeProvider>
    </KeyboardProvider>
  );
}
