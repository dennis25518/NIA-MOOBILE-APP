import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  StyleProp,
  ImageStyle,
  ViewStyle,
  TouchableOpacity,
} from 'react-native';
import { Image, ImageProps } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Skeleton } from './Skeleton';
import { useTheme } from '../../lib/core/themeContext';

interface SkeletonImageProps {
  source: ImageProps['source'];
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageProps['contentFit'];
  priority?: ImageProps['priority'];
  borderRadius?: number;
  onPress?: () => void;
  onLoad?: ImageProps['onLoad'];
  children?: React.ReactNode;
}

/**
 * High-performance image component with built-in shimmering skeleton loading,
 * automatic disk & memory caching, and graceful failure handling.
 */
export const SkeletonImage: React.FC<SkeletonImageProps> = ({
  source,
  style,
  containerStyle,
  contentFit = 'cover',
  priority = 'normal',
  borderRadius = 0,
  onPress,
  onLoad,
  children,
}) => {
  const { colors } = useTheme();
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  // Flatten styles to extract width & height if needed
  const flattenedStyle = StyleSheet.flatten(style) || {};
  const width = flattenedStyle.width ?? '100%';
  const height = flattenedStyle.height ?? '100%';
  const finalBorderRadius = (flattenedStyle.borderRadius as number) ?? borderRadius;

  const content = (
    <View
      style={[
        styles.container,
        {
          width: width as any,
          height: height as any,
          borderRadius: finalBorderRadius,
          backgroundColor: colors.surface,
        },
        containerStyle,
      ]}
    >
      {/* 1. Underlying Shimmer Skeleton (visible until image loads) */}
      {!isLoaded && !hasError && (
        <View style={StyleSheet.absoluteFill}>
          <Skeleton
            width="100%"
            height="100%"
            borderRadius={finalBorderRadius}
          />
        </View>
      )}

      {/* 2. Expo Fast Cached Image */}
      {!hasError ? (
        <Image
          source={source}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: finalBorderRadius },
            style,
          ]}
          contentFit={contentFit}
          priority={priority}
          cachePolicy="memory-disk"
          transition={250}
          onLoadStart={() => {
            setIsLoaded(false);
            setHasError(false);
          }}
          onLoad={(event) => {
            setIsLoaded(true);
            onLoad?.(event);
          }}
          onError={() => {
            setIsLoaded(true);
            setHasError(true);
          }}
        />
      ) : (
        /* 3. Fallback Error View */
        <View
          style={[
            styles.errorContainer,
            {
              borderRadius: finalBorderRadius,
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons name="image-outline" size={28} color={colors.textMuted} />
        </View>
      )}

      {/* 4. Overlay Children (e.g. badges, price tags, indicators) */}
      {children}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={onPress}
        style={{ width: width as any, height: height as any }}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return content;
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  errorContainer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
