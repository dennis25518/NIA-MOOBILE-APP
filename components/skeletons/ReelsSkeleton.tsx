import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';

/**
 * Full-screen immersive OLED-dark vertical video skeleton matching ReelsTab.
 */
export const ReelsSkeleton: React.FC = () => {
  const insets = useSafeAreaInsets();
  const topOffset = Math.max(insets.top, Platform.OS === 'ios' ? 50 : 28);
  const bottomOffset = 68 + Math.max(insets.bottom, 10);

  return (
    <View style={styles.root}>
      {/* Top centered For You | Following switcher shimmer */}
      <View style={[styles.topHeader, { paddingTop: topOffset }]}>
        <Skeleton width={68} height={22} borderRadius={8} dark />
        <Skeleton width={76} height={22} borderRadius={8} dark />
      </View>

      {/* Bottom overlay shimmer (creator info on left, action rail on right) */}
      <View style={[styles.bottomOverlay, { paddingBottom: bottomOffset }]}>
        <View style={styles.leftCol}>
          <View style={styles.creatorRow}>
            <SkeletonCircle size={36} dark style={{ marginRight: 10 }} />
            <SkeletonText width={116} height={14} dark style={{ marginRight: 8 }} />
            <Skeleton width={64} height={24} borderRadius={12} dark />
          </View>
          <SkeletonText width="82%" height={14} dark style={{ marginBottom: 6 }} />
          <SkeletonText width="58%" height={12} dark style={{ marginBottom: 10 }} />
          <View style={styles.ctaRow}>
            <Skeleton width={110} height={32} borderRadius={16} dark style={{ marginRight: 8 }} />
            <Skeleton width={92} height={32} borderRadius={16} dark />
          </View>
        </View>

        <View style={styles.rightRail}>
          <SkeletonCircle size={44} dark style={{ marginBottom: 18 }} />
          <SkeletonCircle size={40} dark style={{ marginBottom: 18 }} />
          <SkeletonCircle size={40} dark style={{ marginBottom: 18 }} />
          <SkeletonCircle size={40} dark />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  bottomOverlay: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
  },
  leftCol: {
    flex: 1,
    paddingRight: 16,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rightRail: {
    alignItems: 'center',
  },
});
