import React, { useEffect } from 'react';
import { Image as RNImage, View } from 'react-native';
import { Image } from 'expo-image';
import * as Font from 'expo-font';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { warmGalleryCache } from '../../lib/media/galleryCache';

// Critical local UI & payment assets pre-warmed into RAM at app startup (0ms paint delay)
const PRELOAD_LOCAL_ASSETS = [
  require('../../assets/nia-logo.png'),
  require('../../assets/black-badge.png'),
  require('../../assets/coin.svg'),
  require('../../assets/mobile networks/Vodacom.svg'),
  require('../../assets/mobile networks/YAS.svg'),
  require('../../assets/mobile networks/Airtel.svg'),
  require('../../assets/mobile networks/Halotel.svg'),
];

/**
 * Silently pre-warms critical local images, SVGs, and navtab icon fonts
 * into memory on startup so bottom navtab icons (Video, Notifications, etc.)
 * render immediately on frame 0 without waiting for network fetches.
 */
export const AssetPreloader: React.FC = () => {
  useEffect(() => {
    try {
      void Font.loadAsync({
        ...Ionicons.font,
        ...MaterialCommunityIcons.font,
      }).catch(() => {});
    } catch {}

    try {
      const uris = PRELOAD_LOCAL_ASSETS.map((mod) => RNImage.resolveAssetSource(mod)?.uri).filter(
        (u): u is string => Boolean(u)
      );
      if (uris.length > 0) {
        Image.prefetch(uris, 'memory-disk').catch(() => {});
      }
    } catch {}

    // Pre-warm recent device gallery photos/videos silently if permission is already granted
    const timer = setTimeout(() => {
      void warmGalleryCache();
    }, 800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
    >
      {PRELOAD_LOCAL_ASSETS.map((asset, idx) => (
        <Image
          key={idx}
          source={asset}
          style={{ width: 24, height: 24 }}
          contentFit="contain"
          cachePolicy="memory-disk"
          priority="high"
          transition={0}
        />
      ))}
    </View>
  );
};
