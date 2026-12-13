import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { SellerProfile } from '../../../../types/marketplace';
import { useTheme } from '../../../../lib/core/themeContext';
import {
  BlockedSellerEntry,
  fetchBlockedSellersWithProfiles,
  subscribeToBlockChanges,
} from '../../../../lib/auth/blockService';
import { DefaultUserAvatar } from '../../../common/DefaultUserAvatar';

interface BlockedAccountsViewProps {
  currentSeller: SellerProfile | null;
  unblockingId?: string | null;
  onRequestUnblock: (entry: BlockedSellerEntry) => void;
}

export const BlockedAccountsView: React.FC<BlockedAccountsViewProps> = ({
  currentSeller,
  unblockingId = null,
  onRequestUnblock,
}) => {
  const { colors } = useTheme();
  const [entries, setEntries] = useState<BlockedSellerEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBlocked = useCallback(async () => {
    if (!currentSeller?.id) {
      setEntries([]);
      setLoading(false);
      return;
    }
    const list = await fetchBlockedSellersWithProfiles(currentSeller.id);
    setEntries(list);
    setLoading(false);
  }, [currentSeller?.id]);

  useEffect(() => {
    setLoading(true);
    void loadBlocked();
  }, [loadBlocked]);

  useEffect(() => {
    const unsubscribe = subscribeToBlockChanges(() => {
      void loadBlocked();
    });
    return unsubscribe;
  }, [loadBlocked]);

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="small" color={colors.textPrimary} />
      </View>
    );
  }

  if (entries.length === 0) {
    return (
      <View
        style={[
          styles.emptyCard,
          { backgroundColor: colors.cardBg, borderColor: colors.border },
        ]}
      >
        <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
          <Ionicons name="ban-outline" size={28} color={colors.textMuted} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
          No Blocked Accounts
        </Text>
        <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
          Accounts you block won&apos;t appear in your feed, stories, or search, and they
          won&apos;t be able to contact you.
        </Text>
      </View>
    );
  }

  return (
    <View>
      <Text style={[styles.helperNote, { color: colors.textMuted }]}>
        Blocked accounts cannot view your profile or listings, and their posts are hidden from
        your feed.
      </Text>

      <View
        style={[
          styles.listCard,
          { backgroundColor: colors.cardBg, borderColor: colors.border },
        ]}
      >
        {entries.map((entry, idx) => {
          const isBusy = unblockingId === entry.id;
          return (
            <View
              key={entry.id}
              style={[
                styles.row,
                idx > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.borderSubtle,
                },
              ]}
            >
              {entry.avatar_url ? (
                <Image
                  source={{ uri: entry.avatar_url }}
                  style={[styles.avatar, { backgroundColor: colors.surface }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <DefaultUserAvatar size={44} style={{ marginRight: 12 }} />
              )}

              <View style={styles.infoCol}>
                <View style={styles.nameRow}>
                  <Text
                    style={[styles.nameText, { color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {entry.full_name}
                  </Text>
                  {entry.is_verified && (
                    <Image
                      source={require('../../../../assets/black-badge.png')}
                      style={[
                        styles.verifiedBadge,
                        colors.logoTint ? { tintColor: colors.logoTint } : undefined,
                      ]}
                      contentFit="contain"
                    />
                  )}
                </View>
                {Boolean(entry.location) && (
                  <Text
                    style={[styles.locationText, { color: colors.textMuted }]}
                    numberOfLines={1}
                  >
                    {entry.location}
                  </Text>
                )}
              </View>

              <TouchableOpacity
                style={[
                  styles.unblockBtn,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => onRequestUnblock(entry)}
                disabled={isBusy}
                activeOpacity={0.78}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <Text style={[styles.unblockBtnText, { color: colors.textPrimary }]}>
                    Unblock
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  centerBox: {
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 32,
    paddingHorizontal: 22,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19.5,
    textAlign: 'center',
  },
  helperNote: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  listCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
  },
  infoCol: {
    flex: 1,
    marginRight: 10,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameText: {
    fontSize: 14.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  verifiedBadge: {
    width: 15,
    height: 15,
    marginLeft: 5,
  },
  locationText: {
    fontSize: 12,
    marginTop: 2,
  },
  unblockBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 78,
  },
  unblockBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
