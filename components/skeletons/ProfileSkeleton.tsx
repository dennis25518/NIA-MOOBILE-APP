import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView, Dimensions } from 'react-native';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_ITEM_WIDTH = (SCREEN_WIDTH - 42) / 2;

export const ProfileSkeleton: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      style={styles.root}
      contentContainerStyle={styles.container}
    >
      {/* 1. Header Profile Card */}
      <View style={styles.profileHeader}>
        <SkeletonCircle size={84} style={{ marginBottom: 12 }} />
        <SkeletonText width={160} height={18} style={{ marginBottom: 6 }} />
        <SkeletonText width={120} height={12} style={{ marginBottom: 14 }} />

        {/* Action Buttons (Edit Profile / Settings) */}
        <View style={styles.actionsRow}>
          <Skeleton width={130} height={36} borderRadius={18} style={{ marginRight: 10 }} />
          <Skeleton width={40} height={36} borderRadius={18} />
        </View>
      </View>

      {/* 2. Stats Row (Posts, Followers, Following) */}
      <View style={styles.statsRow}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={styles.statBox}>
            <Skeleton width={40} height={18} style={{ marginBottom: 4 }} />
            <Skeleton width={56} height={12} />
          </View>
        ))}
      </View>

      {/* 3. Tab Pills */}
      <View style={styles.tabsRow}>
        <Skeleton width="48%" height={38} borderRadius={10} />
        <Skeleton width="48%" height={38} borderRadius={10} />
      </View>

      {/* 4. 2-Column Product Grid Shimmer */}
      <View style={styles.gridContainer}>
        {[1, 2, 3, 4].map((item) => (
          <View key={item} style={styles.gridCard}>
            <Skeleton width="100%" height={GRID_ITEM_WIDTH} borderRadius={12} style={{ marginBottom: 8 }} />
            <Skeleton width={70} height={14} borderRadius={4} style={{ marginBottom: 6 }} />
            <SkeletonText width="90%" height={12} style={{ marginBottom: 4 }} />
            <SkeletonText width="60%" height={10} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    container: {
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 96,
    },
    profileHeader: {
      alignItems: 'center',
      marginBottom: 20,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 6,
    },
    statsRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      paddingVertical: 14,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 20,
    },
    statBox: {
      alignItems: 'center',
      flex: 1,
    },
    tabsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    gridContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
    },
    gridCard: {
      width: GRID_ITEM_WIDTH,
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 8,
      marginBottom: 14,
    },
  });
