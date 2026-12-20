import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../../../lib/core/textNormalize';
import { SellerProfile } from '../../../../types/marketplace';
import { DefaultUserAvatar } from '../../../common/DefaultUserAvatar';

interface ManageAccountViewProps {
  currentSeller: SellerProfile | null;
  onPressDeleteAccount: () => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatJoinedMonthYear(dateStr?: string): string {
  if (!dateStr) return 'Recently';
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return 'Recently';
    return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return 'Recently';
  }
}

export const ManageAccountView: React.FC<ManageAccountViewProps> = ({
  currentSeller,
  onPressDeleteAccount,
}) => {
  const { colors } = useTheme();
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const displayName = sanitizeDisplayName(currentSeller?.full_name, 'Nia Member');
  const joinedText = formatJoinedMonthYear(currentSeller?.created_at);
  const locationText = currentSeller?.location?.trim() || 'Tanzania';
  const phoneText = currentSeller?.phone || 'Not set';

  return (
    <View style={styles.container}>
      {/* Centered Profile Hero */}
      <View style={styles.heroWrap}>
        {currentSeller?.avatar_url ? (
          <Image
            source={{ uri: currentSeller.avatar_url }}
            style={styles.avatar}
            contentFit="cover"
          />
        ) : (
          <DefaultUserAvatar size={84} />
        )}
        <View style={styles.nameRow}>
          <Text style={[styles.displayName, { color: colors.textPrimary }]} numberOfLines={1}>
            {displayName}
          </Text>
          {Boolean(currentSeller?.is_verified) && (
            <Image
              source={require('../../../../assets/black-badge.png')}
              style={styles.verifiedBadge}
              contentFit="contain"
              tintColor={colors.logoTint}
            />
          )}
        </View>
      </View>

      {/* Open Account Info Rows */}
      <View style={styles.infoList}>
        <View style={styles.infoRow}>
          <Ionicons
            name="calendar-outline"
            size={22}
            color={colors.textPrimary}
            style={styles.infoIcon}
          />
          <View style={styles.infoTextBlock}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>Date joined</Text>
            <Text style={[styles.infoValue, { color: colors.textSecondary }]}>{joinedText}</Text>
          </View>
        </View>

        <View style={styles.infoRow}>
          <Ionicons
            name="location-outline"
            size={22}
            color={colors.textPrimary}
            style={styles.infoIcon}
          />
          <View style={styles.infoTextBlock}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>
              Account based in
            </Text>
            <Text style={[styles.infoValue, { color: colors.textSecondary }]}>{locationText}</Text>
          </View>
        </View>

        <View style={styles.infoRow}>
          <Ionicons
            name="call-outline"
            size={22}
            color={colors.textPrimary}
            style={styles.infoIcon}
          />
          <View style={styles.infoTextBlock}>
            <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>Phone number</Text>
            <Text style={[styles.infoValue, { color: colors.textSecondary }]}>{phoneText}</Text>
          </View>
        </View>
      </View>

      {/* Delete Account Card */}
      <TouchableOpacity
        style={[
          styles.deleteCard,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.dangerBorder,
          },
        ]}
        onPress={() => {
          triggerHaptic();
          onPressDeleteAccount();
        }}
        activeOpacity={0.75}
      >
        <View style={styles.deleteRow}>
          <View style={[styles.deleteIconCircle, { backgroundColor: colors.dangerBg }]}>
            <Ionicons name="trash-outline" size={21} color={colors.danger} />
          </View>
          <Text style={[styles.deleteTitle, { color: colors.danger }]}>Delete Account</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.danger} />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 36,
    paddingTop: 4,
  },
  heroWrap: {
    paddingTop: 12,
    paddingBottom: 24,
    alignItems: 'center',
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
  },
  displayName: {
    fontSize: 20,
    fontWeight: '800',
  },
  verifiedBadge: {
    width: 16,
    height: 16,
    marginLeft: 6,
  },
  infoList: {
    paddingHorizontal: 4,
    gap: 20,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  infoIcon: {
    marginRight: 14,
    marginTop: 2,
  },
  infoTextBlock: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  deleteCard: {
    marginTop: 24,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deleteIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deleteTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
});
