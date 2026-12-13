import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

export const WalletSkeleton: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      style={styles.root}
      contentContainerStyle={styles.container}
    >
      {/* 1. Large Balance Card */}
      <View style={styles.balanceCard}>
        <Skeleton width={110} height={14} style={{ marginBottom: 12 }} />
        <Skeleton width={190} height={34} borderRadius={8} style={{ marginBottom: 16 }} />

        <View style={styles.subBalancesRow}>
          <View>
            <Skeleton width={70} height={10} style={{ marginBottom: 4 }} />
            <Skeleton width={90} height={14} />
          </View>
          <View>
            <Skeleton width={70} height={10} style={{ marginBottom: 4 }} />
            <Skeleton width={90} height={14} />
          </View>
        </View>

        <Skeleton width="100%" height={44} borderRadius={12} style={{ marginTop: 18 }} />
      </View>

      {/* 2. Quick Action Buttons */}
      <View style={styles.quickActionsRow}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={styles.quickActionItem}>
            <SkeletonCircle size={48} style={{ marginBottom: 8 }} />
            <Skeleton width={50} height={10} borderRadius={4} />
          </View>
        ))}
      </View>

      {/* 3. Transaction History List */}
      <View style={styles.historySection}>
        <View style={styles.sectionHeader}>
          <Skeleton width={130} height={18} />
          <Skeleton width={60} height={14} />
        </View>

        {[1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={styles.transactionRow}>
            <SkeletonCircle size={42} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <SkeletonText width={130} height={14} style={{ marginBottom: 6 }} />
              <SkeletonText width={80} height={10} />
            </View>
            <Skeleton width={75} height={16} borderRadius={6} />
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
    balanceCard: {
      backgroundColor: colors.cardBg,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      marginBottom: 20,
    },
    subBalancesRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.borderSubtle,
    },
    quickActionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginBottom: 24,
    },
    quickActionItem: {
      alignItems: 'center',
    },
    historySection: {
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    transactionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
  });
