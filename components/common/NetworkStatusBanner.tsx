import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { networkMonitor } from '../../lib/core/networkManager';
import { useTheme } from '../../lib/core/themeContext';

/**
 * Global Instagram/YouTube-style non-blocking connectivity pill.
 * - Hidden when online (0 visual footprint).
 * - Slides in cleanly with "No internet connection" when offline.
 * - Gently probes connectivity every 5s while offline and flashes "Back online" on recovery.
 */
export const NetworkStatusBanner: React.FC = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [bannerState, setBannerState] = useState<'hidden' | 'offline' | 'back_online'>('hidden');
  const wasOfflineRef = useRef(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    const unsubscribe = networkMonitor.subscribe((online) => {
      if (!online) {
        wasOfflineRef.current = true;
        if (hideTimer) clearTimeout(hideTimer);
        setBannerState('offline');

        if (!pollInterval) {
          pollInterval = setInterval(() => {
            networkMonitor.checkConnectivity();
          }, 5000);
        }
      } else {
        if (pollInterval) {
          clearInterval(pollInterval);
          pollInterval = null;
        }
        if (wasOfflineRef.current) {
          wasOfflineRef.current = false;
          setBannerState('back_online');
          if (hideTimer) clearTimeout(hideTimer);
          hideTimer = setTimeout(() => {
            setBannerState('hidden');
          }, 2200);
        }
      }
    });

    return () => {
      unsubscribe();
      if (hideTimer) clearTimeout(hideTimer);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, []);

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: bannerState === 'hidden' ? 0 : 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [bannerState, fadeAnim]);

  if (bannerState === 'hidden') return null;

  const isBackOnline = bannerState === 'back_online';

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrapper,
        {
          top: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 16) + 6,
          opacity: fadeAnim,
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          { backgroundColor: colors.primaryBg },
          isBackOnline && styles.pillOnline,
        ]}
      >
        <Ionicons
          name={isBackOnline ? 'wifi' : 'cloud-offline-outline'}
          size={15}
          color={isBackOnline ? '#FFFFFF' : colors.primaryText}
        />
        <Text
          style={[
            styles.pillText,
            { color: isBackOnline ? '#FFFFFF' : colors.primaryText },
          ]}
        >
          {isBackOnline ? 'Back online' : 'No internet connection'}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 9999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.22,
        shadowRadius: 6,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  pillOnline: {
    backgroundColor: '#059669',
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.1,
  },
});
