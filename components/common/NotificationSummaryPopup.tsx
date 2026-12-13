import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface NotificationCategoryCounts {
  orders: number;
  followers: number;
  reviews: number;
  other: number;
}

interface NotificationSummaryPopupProps {
  visible: boolean;
  counts: NotificationCategoryCounts;
  bottomOffset: number;
  bellCenterFromRight: number;
  onPress: () => void;
}

const formatCompactCount = (count: number) => (count > 99 ? '99+' : String(count));

/**
 * TikTok / Instagram-style red notification breakdown bubble floating directly above Tab 4 (Bell).
 * Springs in on app launch (when unread > 0) or live incoming alerts and auto-dismisses cleanly.
 */
export const NotificationSummaryPopup: React.FC<NotificationSummaryPopupProps> = ({
  visible,
  counts,
  bottomOffset,
  bellCenterFromRight,
  onPress,
}) => {
  const total = counts.orders + counts.followers + counts.reviews + counts.other;
  const shouldShow = visible && total > 0;

  const [rendered, setRendered] = useState(shouldShow);
  const [pillWidth, setPillWidth] = useState(110);
  const progressAnim = useRef(new Animated.Value(shouldShow ? 1 : 0)).current;

  useEffect(() => {
    if (shouldShow) {
      setRendered(true);
      Animated.spring(progressAnim, {
        toValue: 1,
        friction: 7,
        tension: 110,
        useNativeDriver: true,
      }).start();
    } else if (rendered) {
      Animated.timing(progressAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setRendered(false);
        }
      });
    }
  }, [shouldShow, rendered, progressAnim]);

  if (!rendered || total === 0) return null;

  const items: { key: string; icon: keyof typeof Ionicons.glyphMap; count: number }[] = [];
  if (counts.orders > 0) items.push({ key: 'orders', icon: 'bag-handle', count: counts.orders });
  if (counts.followers > 0) items.push({ key: 'followers', icon: 'person', count: counts.followers });
  if (counts.reviews > 0) items.push({ key: 'reviews', icon: 'star', count: counts.reviews });
  if (counts.other > 0) items.push({ key: 'other', icon: 'notifications', count: counts.other });

  if (items.length === 0) return null;

  const pillRight = Math.max(12, Math.round(bellCenterFromRight - pillWidth / 2));
  const arrowRightInPill = Math.max(
    12,
    Math.min(pillWidth - 26, Math.round(bellCenterFromRight - pillRight - 7))
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: bottomOffset,
          right: pillRight,
          opacity: progressAnim,
          transform: [
            {
              translateY: progressAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [10, 0],
              }),
            },
            {
              scale: progressAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0.85, 1],
              }),
            },
          ],
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={onPress}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && Math.abs(w - pillWidth) > 2) {
            setPillWidth(w);
          }
        }}
        style={styles.pill}
      >
        {items.map((item) => (
          <View key={item.key} style={styles.categoryItem}>
            <Ionicons name={item.icon} size={14} color="#FFFFFF" />
            <Text style={styles.countText}>{formatCompactCount(item.count)}</Text>
          </View>
        ))}
      </TouchableOpacity>
      <View style={[styles.arrowDown, { right: arrowRightInPill }]} pointerEvents="none" />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    zIndex: 60,
    elevation: 14,
    alignItems: 'flex-end',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FF3B30',
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
  },
  categoryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  countText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    includeFontPadding: false,
  },
  arrowDown: {
    position: 'absolute',
    bottom: -6,
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#FF3B30',
  },
});
