import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Dimensions,
  Linking,
  TouchableWithoutFeedback,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../lib/core/themeContext';
import { MatchedContactSeller } from '../../lib/auth/contactSyncService';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export type ContactSyncModalStage = 'syncing' | 'results' | 'permission_denied' | 'error';

interface ContactSyncModalProps {
  visible: boolean;
  stage: ContactSyncModalStage;
  matches: MatchedContactSeller[];
  followedSellerIds: string[];
  errorMessage?: string | null;
  onClose: () => void;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onFollowAll?: (sellerIds: string[]) => void;
  onSelectSeller?: (seller: MatchedContactSeller) => void;
  onRetrySync?: () => void;
}

export const ContactSyncModal: React.FC<ContactSyncModalProps> = ({
  visible,
  stage,
  matches,
  followedSellerIds,
  errorMessage,
  onClose,
  onToggleFollow,
  onFollowAll,
  onSelectSeller,
  onRetrySync,
}) => {
  const { colors, isDark } = useTheme();
  if (!visible) return null;

  const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const unfollowedMatchIds = matches
    .filter((m) => !followedSellerIds.includes(m.id))
    .map((m) => m.id);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.cardBg,
                  borderColor: colors.border,
                  borderWidth: isDark ? 1 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              {/* Top Close Button */}
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => {
                  triggerHaptic();
                  onClose();
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={21} color={colors.textSecondary} />
              </TouchableOpacity>

              {/* STAGE 1: SYNCING */}
              {stage === 'syncing' && (
                <View style={styles.centeredState}>
                  <View style={[styles.iconCircle, { backgroundColor: colors.surfaceElevated }]}>
                    <ActivityIndicator size="large" color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    Finding People You Know
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    Checking your contacts to match friends &amp; local sellers already on NIA...
                  </Text>
                </View>
              )}

              {/* STAGE 2: PERMISSION DENIED */}
              {stage === 'permission_denied' && (
                <View style={styles.centeredState}>
                  <View style={[styles.iconCircle, { backgroundColor: colors.surfaceElevated }]}>
                    <Ionicons name="lock-closed-outline" size={28} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    Allow Contacts Access
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    Turn on Contacts permission in your phone settings so NIA can show friends &amp; trusted merchants you already know.
                  </Text>
                  <View style={styles.actionsCol}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
                      onPress={() => {
                        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                        onClose();
                        Linking.openSettings().catch(() => {});
                      }}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>
                        Open Settings
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: colors.surface }]}
                      onPress={() => {
                        triggerHaptic();
                        onClose();
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.secondaryBtnText, { color: colors.textSecondary }]}>
                        Not Now
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* STAGE 3: ERROR */}
              {stage === 'error' && (
                <View style={styles.centeredState}>
                  <View
                    style={[
                      styles.iconCircle,
                      { backgroundColor: 'rgba(239, 68, 68, 0.12)' },
                    ]}
                  >
                    <Ionicons name="alert-circle-outline" size={30} color="#EF4444" />
                  </View>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    Could Not Sync Contacts
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    {errorMessage || 'Something went wrong while matching your contacts. Please try again.'}
                  </Text>
                  <View style={styles.actionsCol}>
                    {onRetrySync && (
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
                        onPress={() => {
                          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                          onRetrySync();
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>
                          Try Again
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: colors.surface }]}
                      onPress={() => {
                        triggerHaptic();
                        onClose();
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.secondaryBtnText, { color: colors.textSecondary }]}>
                        Close
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* STAGE 4: MATCHED CONTACTS RESULTS */}
              {stage === 'results' && matches.length === 0 && (
                <View style={styles.centeredState}>
                  <View style={[styles.iconCircle, { backgroundColor: colors.surfaceElevated }]}>
                    <Ionicons name="people-outline" size={28} color={colors.textPrimary} />
                  </View>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    Contacts Synced
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    None of your contacts are on NIA yet. As soon as any of them join, they will appear automatically in Suggested for you.
                  </Text>
                  <View style={styles.actionsCol}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
                      onPress={() => {
                        triggerHaptic();
                        onClose();
                      }}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>
                        Done
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {stage === 'results' && matches.length > 0 && (
                <View style={{ width: '100%' }}>
                  {/* Header */}
                  <View style={styles.resultsHeader}>
                    <View style={[styles.smallIconBadge, { backgroundColor: colors.surfaceElevated }]}>
                      <Ionicons name="people" size={20} color={colors.textPrimary} />
                    </View>
                    <Text style={[styles.title, { color: colors.textPrimary, marginBottom: 4 }]}>
                      People You Know on NIA
                    </Text>
                    <Text style={[styles.resultsSubtitle, { color: colors.textSecondary }]}>
                      {matches.length} {matches.length === 1 ? 'person' : 'people'} from your contacts
                    </Text>
                  </View>

                  {/* Scrollable Matched Accounts List */}
                  <ScrollView
                    style={{ maxHeight: Math.min(310, SCREEN_HEIGHT * 0.38) }}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ paddingVertical: 4 }}
                  >
                    {matches.map((acc, idx) => {
                      const isFollowing = followedSellerIds.includes(acc.id);
                      return (
                        <View
                          key={acc.id}
                          style={[
                            styles.accountRow,
                            idx < matches.length - 1 && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: colors.borderSubtle,
                            },
                          ]}
                        >
                          <TouchableOpacity
                            style={styles.accountLeftTap}
                            onPress={() => {
                              triggerHaptic();
                              if (onSelectSeller) {
                                onClose();
                                onSelectSeller(acc);
                              }
                            }}
                            activeOpacity={0.78}
                          >
                            {acc.avatar_url ? (
                              <Image
                                source={{ uri: acc.avatar_url }}
                                style={styles.avatar}
                                contentFit="cover"
                              />
                            ) : (
                              <DefaultUserAvatar size={44} style={{ marginRight: 11 }} />
                            )}

                            <View style={{ flex: 1, marginRight: 8 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text
                                  style={[styles.accountName, { color: colors.textPrimary }]}
                                  numberOfLines={1}
                                >
                                  {acc.full_name}
                                </Text>
                                {Boolean(acc.is_verified) && (
                                  <Image
                                    source={require('../../assets/black-badge.png')}
                                    style={{ width: 14, height: 14, marginLeft: 4 }}
                                    contentFit="contain"
                                    tintColor={colors.logoTint}
                                  />
                                )}
                              </View>
                              <Text
                                style={[styles.accountSub, { color: colors.textSecondary }]}
                                numberOfLines={1}
                              >
                                In your contacts{acc.location ? ` · ${acc.location}` : ''}
                              </Text>
                            </View>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={[
                              styles.rowFollowBtn,
                              {
                                backgroundColor: isFollowing ? colors.surface : colors.primaryBg,
                                borderWidth: isFollowing ? 1 : 0,
                                borderColor: colors.border,
                              },
                            ]}
                            onPress={() => {
                              triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                              onToggleFollow(acc.id, acc.full_name);
                            }}
                            activeOpacity={0.85}
                          >
                            <Text
                              style={[
                                styles.rowFollowBtnText,
                                {
                                  color: isFollowing ? colors.textPrimary : colors.primaryText,
                                },
                              ]}
                            >
                              {isFollowing ? 'Following' : 'Follow'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>

                  {/* Footer Actions */}
                  <View
                    style={[
                      styles.actionsCol,
                      {
                        marginTop: 14,
                        paddingTop: 12,
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      },
                    ]}
                  >
                    {unfollowedMatchIds.length > 0 && onFollowAll && (
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
                        onPress={() => {
                          triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
                          onFollowAll(unfollowedMatchIds);
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>
                          Follow All ({unfollowedMatchIds.length})
                        </Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={[
                        styles.secondaryBtn,
                        {
                          backgroundColor:
                            unfollowedMatchIds.length === 0 ? colors.primaryBg : colors.surface,
                        },
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        onClose();
                      }}
                      activeOpacity={0.82}
                    >
                      <Text
                        style={[
                          styles.secondaryBtnText,
                          {
                            color:
                              unfollowedMatchIds.length === 0
                                ? colors.primaryText
                                : colors.textSecondary,
                          },
                        ]}
                      >
                        Done
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: Math.min(SCREEN_WIDTH - 44, 380),
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 18,
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  centeredState: {
    alignItems: 'center',
    paddingTop: 10,
  },
  iconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  smallIconBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  resultsHeader: {
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  resultsSubtitle: {
    fontSize: 13,
    textAlign: 'center',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  accountLeftTap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 11,
  },
  accountName: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  accountSub: {
    fontSize: 12,
    marginTop: 2,
  },
  rowFollowBtn: {
    paddingHorizontal: 15,
    paddingVertical: 7,
    borderRadius: 10,
    minWidth: 82,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowFollowBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionsCol: {
    width: '100%',
    gap: 8,
  },
  primaryBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    width: '100%',
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
});
