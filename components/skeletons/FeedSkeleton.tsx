import React, { useMemo } from 'react';
import { View, StyleSheet, ScrollView, Dimensions } from 'react-native';
import { Skeleton, SkeletonCircle, SkeletonText } from '../common/Skeleton';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const SKELETON_MEDIA_HEIGHT = Math.min(Math.round(Dimensions.get('window').width * 1.05), 420);

interface FeedSkeletonProps {
  postCount?: number;
}

export const FeedSkeleton: React.FC<FeedSkeletonProps> = ({ postCount = 2 }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      style={styles.root}
      contentContainerStyle={styles.container}
    >
      {/* 1. Top Bar: Logo + Search Icon (matches HomeFeedTab) */}
      <View style={styles.topBar}>
        <Skeleton width={82} height={26} borderRadius={6} />
        <SkeletonCircle size={32} />
      </View>

      {/* 2. Top Stories Horizontal Row */}
      <View style={styles.storiesContainer}>
        {[1, 2, 3, 4, 5].map((key) => (
          <View key={key} style={styles.storyItem}>
            <SkeletonCircle size={64} style={{ marginBottom: 6 }} />
            <SkeletonText width={48} height={10} borderRadius={4} />
          </View>
        ))}
      </View>

      {/* 3. Full-Bleed Social Feed Cards Shimmer */}
      {Array.from({ length: postCount }).map((_, index) => (
        <View key={index} style={styles.postContainer}>
          {/* Header Row */}
          <View style={styles.cardHeader}>
            <View style={styles.sellerInfoRow}>
              <SkeletonCircle size={38} style={{ marginRight: 10 }} />
              <View>
                <SkeletonText width={124} height={13} style={{ marginBottom: 5 }} />
                <SkeletonText width={74} height={10} />
              </View>
            </View>
            <Skeleton width={68} height={28} borderRadius={14} />
          </View>

          {/* Full-Bleed Media Shimmer */}
          <Skeleton width="100%" height={SKELETON_MEDIA_HEIGHT} borderRadius={0} />

          {/* Footer / Price & Quick Actions */}
          <View style={styles.cardFooter}>
            <View style={styles.priceRow}>
              <Skeleton width={104} height={18} borderRadius={6} />
              <Skeleton width={56} height={14} borderRadius={4} />
            </View>
            <SkeletonText width="82%" height={14} style={{ marginTop: 9, marginBottom: 5 }} />
            <SkeletonText width="52%" height={12} style={{ marginBottom: 12 }} />

            <View style={styles.actionButtonsRow}>
              <SkeletonCircle size={34} style={{ marginRight: 10 }} />
              <SkeletonCircle size={34} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }} />
              <Skeleton width={108} height={34} borderRadius={17} />
            </View>
          </View>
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
      paddingBottom: 96,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    storiesContainer: {
      flexDirection: 'row',
      paddingHorizontal: 14,
      paddingVertical: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    storyItem: {
      alignItems: 'center',
      marginRight: 14,
    },
    postContainer: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
      paddingBottom: 14,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    sellerInfoRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    cardFooter: {
      paddingHorizontal: 14,
      paddingTop: 12,
    },
    priceRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    actionButtonsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingTop: 4,
    },
  });
