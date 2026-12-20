import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

export interface SuggestedSellerItem {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  location?: string | null;
  is_verified?: boolean;
  subtitle?: string;
  [key: string]: any;
}

interface SuggestedSellersCarouselProps {
  sellers: SuggestedSellerItem[];
  followedSellerIds: string[];
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onOpenSellerProfile?: (seller: SuggestedSellerItem) => void;
  onDismissSeller: (sellerId: string) => void;
  onDismissSection: () => void;
  showContactSyncCard?: boolean;
  isSyncingContacts?: boolean;
  onSyncContacts?: () => void;
  onDismissContactSyncCard?: () => void;
}

const formatShortLocation = (loc?: string | null) => {
  if (!loc) return 'Popular on NIA';
  const parts = loc
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[0] || 'Popular on NIA';
};

export const SuggestedSellersCarousel: React.FC<SuggestedSellersCarouselProps> = React.memo(
  ({
    sellers,
    followedSellerIds,
    onToggleFollow,
    onOpenSellerProfile,
    onDismissSeller,
    onDismissSection,
    showContactSyncCard = false,
    isSyncingContacts = false,
    onSyncContacts,
    onDismissContactSyncCard,
  }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);

    if ((!sellers || sellers.length === 0) && !showContactSyncCard) return null;

    const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
      try {
        Haptics.impactAsync(style);
      } catch {}
    };

    return (
      <View style={styles.sectionContainer}>
        {/* Section Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.headerTitle}>Suggested for you</Text>
            <Text style={styles.headerSubtitle}>Merchants you may want to follow</Text>
          </View>
          <TouchableOpacity
            style={styles.closeSectionBtn}
            onPress={() => {
              triggerHaptic();
              onDismissSection();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={20} color="#64748B" />
          </TouchableOpacity>
        </View>

        {/* Horizontal Cards Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          nestedScrollEnabled={true}
          directionalLockEnabled={true}
          contentContainerStyle={styles.scrollContent}
        >
          {/* Privacy-First Contact Sync Discovery Card */}
          {showContactSyncCard && onSyncContacts && (
            <View style={styles.card}>
              {onDismissContactSyncCard && (
                <TouchableOpacity
                  style={styles.cardDismissBtn}
                  onPress={() => {
                    triggerHaptic();
                    onDismissContactSyncCard();
                  }}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={15} color="#94A3B8" />
                </TouchableOpacity>
              )}

              <View style={styles.cardProfileTap}>
                <View
                  style={[
                    styles.avatarWrap,
                    {
                      backgroundColor: colors.surfaceElevated,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    },
                  ]}
                >
                  <Ionicons name="people-outline" size={32} color={colors.textPrimary} />
                </View>

                <View style={styles.nameRow}>
                  <Text style={styles.sellerName} numberOfLines={1}>
                    People you know
                  </Text>
                </View>

                <Text style={styles.sellerSubtitle} numberOfLines={1}>
                  Find contacts on NIA
                </Text>
              </View>

              <TouchableOpacity
                style={styles.followBtn}
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  onSyncContacts();
                }}
                disabled={isSyncingContacts}
                activeOpacity={0.85}
              >
                {isSyncingContacts ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.followBtnText}>Sync Contacts</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {sellers.map((seller) => {
            const isFollowing = followedSellerIds.includes(seller.id);
            const subtitle = seller.subtitle || (seller.is_verified ? 'Popular on NIA' : formatShortLocation(seller.location));

            return (
              <View key={seller.id} style={styles.card}>
                {/* Dismiss Individual Card */}
                <TouchableOpacity
                  style={styles.cardDismissBtn}
                  onPress={() => {
                    triggerHaptic();
                    onDismissSeller(seller.id);
                  }}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={15} color="#94A3B8" />
                </TouchableOpacity>

                {/* Tappable Profile Body */}
                <TouchableOpacity
                  style={styles.cardProfileTap}
                  onPress={() => {
                    triggerHaptic();
                    onOpenSellerProfile?.(seller);
                  }}
                  activeOpacity={0.82}
                >
                  <View style={styles.avatarWrap}>
                    {seller.avatar_url ? (
                      <Image
                        source={{ uri: seller.avatar_url }}
                        style={styles.avatarImage}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : (
                      <DefaultUserAvatar size={74} />
                    )}
                  </View>

                  <View style={styles.nameRow}>
                    <Text style={styles.sellerName} numberOfLines={1}>
                      {seller.full_name || 'Nia Merchant'}
                    </Text>
                    {Boolean(seller.is_verified) && (
                      <Image
                        source={require('../../assets/black-badge.png')}
                        style={styles.verifiedBadge}
                        contentFit="contain"
                        tintColor={colors.logoTint}
                      />
                    )}
                  </View>

                  <Text style={styles.sellerSubtitle} numberOfLines={1}>
                    {subtitle}
                  </Text>
                </TouchableOpacity>

                {/* Follow / Following Button */}
                <TouchableOpacity
                  style={[styles.followBtn, isFollowing && styles.followBtnActive]}
                  onPress={() => {
                    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                    onToggleFollow(seller.id, seller.full_name);
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.followBtnText, isFollowing && styles.followBtnTextActive]}>
                    {isFollowing ? 'Following' : 'Follow'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      </View>
    );
  }
);
SuggestedSellersCarousel.displayName = 'SuggestedSellersCarousel';

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sectionContainer: {
      backgroundColor: colors.bg,
      paddingTop: 14,
      paddingBottom: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
      marginBottom: 4,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      marginBottom: 12,
    },
    headerTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.2,
    },
    headerSubtitle: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.textSecondary,
      marginTop: 1,
    },
    closeSectionBtn: {
      padding: 4,
    },
    scrollContent: {
      paddingHorizontal: 14,
      gap: 10,
    },
    card: {
      width: 154,
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingTop: 14,
      paddingBottom: 12,
      alignItems: 'center',
      position: 'relative',
    },
    cardDismissBtn: {
      position: 'absolute',
      top: 8,
      right: 8,
      zIndex: 5,
      padding: 2,
    },
    cardProfileTap: {
      alignItems: 'center',
      width: '100%',
    },
    avatarWrap: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.iconBg,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      marginBottom: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarImage: {
      width: '100%',
      height: '100%',
    },
    avatarPlaceholder: {
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.iconBg,
    },
    avatarPlaceholderText: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      maxWidth: '100%',
      marginBottom: 3,
    },
    sellerName: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 13,
      height: 13,
      marginLeft: 4,
    },
    sellerSubtitle: {
      fontSize: 11.5,
      fontWeight: '500',
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: 12,
    },
    followBtn: {
      width: '100%',
      height: 34,
      borderRadius: 10,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    followBtnActive: {
      backgroundColor: colors.secondaryBg,
      borderWidth: 1.2,
      borderColor: colors.border,
    },
    followBtnText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primaryText,
    },
    followBtnTextActive: {
      color: colors.textPrimary,
    },
  });
