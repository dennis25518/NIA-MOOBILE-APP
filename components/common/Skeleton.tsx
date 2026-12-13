import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, DimensionValue, ViewStyle, StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../lib/core/themeContext';

interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/**
 * Universal Theme-Aware Shimmer Skeleton primitive for NIA Marketplace.
 * Smoothly pulses opacity and gradient in both Light and OLED Dark themes.
 */
export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 16,
  borderRadius = 8,
  dark,
  style,
  children,
}) => {
  const { isDark } = useTheme();
  const useDark = dark ?? isDark;
  const animatedValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(animatedValue, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: true,
        }),
        Animated.timing(animatedValue, {
          toValue: 0,
          duration: 1100,
          useNativeDriver: true,
        }),
      ])
    );

    animation.start();

    return () => animation.stop();
  }, [animatedValue]);

  const opacity = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: useDark ? [0.45, 0.9] : [0.4, 0.88],
  });

  const baseBg = dark ? '#18181B' : useDark ? '#1C2028' : '#E2E8F0';
  const gradientColors = dark
    ? (['#18181B', '#27272A', '#18181B'] as const)
    : useDark
      ? (['#1C2028', '#292F3B', '#1C2028'] as const)
      : (['#E2E8F0', '#F1F5F9', '#E2E8F0'] as const);

  return (
    <View
      style={[
        styles.skeletonContainer,
        {
          width,
          height,
          borderRadius,
          backgroundColor: baseBg,
        },
        style,
      ]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {children}
    </View>
  );
};

export const SkeletonCircle: React.FC<{
  size: number;
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ size, dark, style }) => (
  <Skeleton width={size} height={size} borderRadius={size / 2} dark={dark} style={style} />
);

export const SkeletonText: React.FC<{
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ width = '100%', height = 14, borderRadius = 6, dark, style }) => (
  <Skeleton width={width} height={height} borderRadius={borderRadius} dark={dark} style={style} />
);

const styles = StyleSheet.create({
  skeletonContainer: {
    overflow: 'hidden',
  },
});
