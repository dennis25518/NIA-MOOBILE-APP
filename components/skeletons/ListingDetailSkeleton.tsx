import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView, Dimensions } from 'react-native';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = Math.round(SCREEN_WIDTH * 1.05);

export const ListingDetailSkeleton: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* 1. Hero Image Shimmer */}
        <View style={styles.heroContainer}>
          <Skeleton width="100%" height={HERO_HEIGHT} borderRadius={0} />
          {/* Top floating nav buttons shimmer */}
          <View style={styles.topNavOverlay}>
            <SkeletonCircle size={40} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <SkeletonCircle size={40} />
              <SkeletonCircle size={40} />
            </View>
          </View>
        </View>

        {/* 2. Content Body */}
        <View style={styles.body}>
          {/* Price & Title */}
          <View style={styles.priceRow}>
            <Skeleton width={140} height={28} borderRadius={8} />
            <Skeleton width={80} height={24} borderRadius={12} />
          </View>
          <SkeletonText width="90%" height={20} style={{ marginTop: 12, marginBottom: 6 }} />
          <SkeletonText width="65%" height={16} style={{ marginBottom: 16 }} />

          {/* Location & Time info row */}
          <View style={styles.metaRow}>
            <Skeleton width={120} height={14} borderRadius={4} />
            <Skeleton width={90} height={14} borderRadius={4} />
          </View>

          {/* 3. Seller Profile Card */}
          <View style={styles.sellerCard}>
            <SkeletonCircle size={52} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <SkeletonText width={130} height={16} style={{ marginBottom: 6 }} />
              <SkeletonText width={90} height={12} />
            </View>
            <Skeleton width={75} height={32} borderRadius={16} />
          </View>

          {/* 4. Specifications Grid */}
          <View style={styles.specsSection}>
            <SkeletonText width={110} height={16} style={{ marginBottom: 12 }} />
            <View style={styles.specsGrid}>
              {[1, 2, 3, 4].map((i) => (
                <View key={i} style={styles.specBox}>
                  <Skeleton width={50} height={10} style={{ marginBottom: 6 }} />
                  <Skeleton width={80} height={14} />
                </View>
              ))}
            </View>
          </View>

          {/* 5. Description Block */}
          <View style={styles.descSection}>
            <SkeletonText width={100} height={16} style={{ marginBottom: 12 }} />
            <SkeletonText width="100%" height={14} style={{ marginBottom: 8 }} />
            <SkeletonText width="95%" height={14} style={{ marginBottom: 8 }} />
            <SkeletonText width="70%" height={14} />
          </View>
        </View>
      </ScrollView>

      {/* 6. Fixed Bottom Action Bar */}
      <View style={styles.bottomBar}>
        <Skeleton width="48%" height={48} borderRadius={24} style={{ marginRight: 10 }} />
        <Skeleton width="48%" height={48} borderRadius={24} />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    scrollContent: {
      paddingBottom: 110,
    },
    heroContainer: {
      width: SCREEN_WIDTH,
      height: HERO_HEIGHT,
      position: 'relative',
      backgroundColor: colors.surface,
    },
    topNavOverlay: {
      position: 'absolute',
      top: 50,
      left: 16,
      right: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    body: {
      padding: 16,
    },
    priceRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    metaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingBottom: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSubtle,
      marginBottom: 16,
    },
    sellerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 12,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 20,
    },
    specsSection: {
      marginBottom: 20,
    },
    specsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    specBox: {
      width: (SCREEN_WIDTH - 42) / 2,
      padding: 12,
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    descSection: {
      marginBottom: 24,
    },
    bottomBar: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: 80,
      backgroundColor: colors.navBg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.navBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
    },
  });
