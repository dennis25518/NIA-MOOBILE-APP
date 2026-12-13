import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from '../../lib/core/themeContext';

/**
 * Theme-aware boot loading screen with centered NIA logo and bottom NIARAILS branding.
 */
export const BootSplashView: React.FC = () => {
  const { colors } = useTheme();

  return (
    <View style={[styles.bootContainer, { backgroundColor: colors.bg }]}>
      <StatusBar style={colors.statusBar} />
      <View style={styles.centeredLogoBox}>
        <View style={{ alignItems: 'center' }}>
          <Image
            source={require('../../assets/nia-logo.png')}
            style={styles.bootLogo}
            contentFit="contain"
            tintColor={colors.logoTint}
            cachePolicy="memory-disk"
            priority="high"
            transition={0}
          />
          <ActivityIndicator size="small" color={colors.textPrimary} style={{ marginTop: 22 }} />
        </View>
      </View>

      <SafeAreaView edges={['bottom']} style={styles.bottomBrandContainer}>
        <Text style={[styles.bottomBrandText, { color: colors.textPrimary }]}>NIARAILS</Text>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  bootContainer: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  centeredLogoBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bootLogo: {
    width: 154,
    height: 60,
  },
  bottomBrandContainer: {
    paddingBottom: Platform.OS === 'ios' ? 24 : 32,
    alignItems: 'center',
  },
  bottomBrandText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 6,
    textAlign: 'center',
  },
});
