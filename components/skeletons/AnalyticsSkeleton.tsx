import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Skeleton, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

export const AnalyticsSkeleton: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      style={styles.root}
      contentContainerStyle={styles.container}
    >
      {/* 1. Date Range Filter Pills */}
      <View style={styles.filterRow}>
        <Skeleton width={75} height={32} borderRadius={16} />
        <Skeleton width={75} height={32} borderRadius={16} />
        <Skeleton width={75} height={32} borderRadius={16} />
      </View>

      {/* 2. Top 4 Metric Cards */}
      <View style={styles.metricsGrid}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={styles.metricCard}>
            <Skeleton width={70} height={12} style={{ marginBottom: 8 }} />
            <Skeleton width={90} height={22} borderRadius={6} style={{ marginBottom: 6 }} />
            <Skeleton width={45} height={10} />
          </View>
        ))}
      </View>

      {/* 3. Performance Chart Card Shimmer */}
      <View style={styles.chartCard}>
        <View style={styles.chartHeader}>
          <Skeleton width={120} height={16} />
          <Skeleton width={60} height={12} />
        </View>
        <Skeleton width="100%" height={180} borderRadius={10} />
      </View>

      {/* 4. Top Listings List Shimmer */}
      <View style={styles.topListingsCard}>
        <Skeleton width={130} height={16} style={{ marginBottom: 14 }} />
        {[1, 2, 3].map((i) => (
          <View key={i} style={styles.topListingRow}>
            <Skeleton width={44} height={44} borderRadius={8} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <SkeletonText width={140} height={14} style={{ marginBottom: 6 }} />
              <SkeletonText width={80} height={10} />
            </View>
            <Skeleton width={50} height={14} borderRadius={4} />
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
    filterRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 16,
    },
    metricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: 12,
      marginBottom: 20,
    },
    metricCard: {
      width: '48%',
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
    },
    chartCard: {
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 20,
    },
    chartHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    topListingsCard: {
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    topListingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
  });
