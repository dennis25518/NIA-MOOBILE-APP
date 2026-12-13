import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

export const NotificationsSkeleton: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      style={styles.root}
      contentContainerStyle={styles.container}
    >
      {/* Top Header */}
      <View style={styles.headerRow}>
        <Skeleton width={132} height={24} borderRadius={6} />
      </View>

      {/* Filter Pills (All, Orders, Social, Wallet) */}
      <View style={styles.filterPillsRow}>
        <Skeleton width={54} height={32} borderRadius={16} />
        <Skeleton width={72} height={32} borderRadius={16} />
        <Skeleton width={68} height={32} borderRadius={16} />
        <Skeleton width={70} height={32} borderRadius={16} />
      </View>

      {/* Section Header */}
      <View style={styles.sectionLabelWrap}>
        <Skeleton width={48} height={11} borderRadius={4} />
      </View>

      {/* Flat Instagram-style Activity Rows */}
      {[1, 2, 3, 4, 5, 6, 7].map((i, idx) => (
        <View key={i} style={[styles.row, idx > 0 && styles.rowBorder]}>
          <SkeletonCircle size={44} style={{ marginRight: 12 }} />
          <View style={{ flex: 1, marginRight: 12 }}>
            <SkeletonText width="88%" height={13} style={{ marginBottom: 6 }} />
            <SkeletonText width="56%" height={11} />
          </View>
          {i % 2 === 0 ? (
            <Skeleton width={78} height={30} borderRadius={8} />
          ) : (
            <Skeleton width={44} height={44} borderRadius={8} />
          )}
        </View>
      ))}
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
      paddingTop: 12,
      paddingBottom: 96,
    },
    headerRow: {
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    filterPillsRow: {
      flexDirection: 'row',
      paddingHorizontal: 16,
      gap: 8,
      paddingBottom: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    sectionLabelWrap: {
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    rowBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
  });
