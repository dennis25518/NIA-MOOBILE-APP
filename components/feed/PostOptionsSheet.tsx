import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { REPORT_REASONS, submitContentReport } from '../../lib/safety/reportService';

interface PostOptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  listing: any | null;
  currentSellerId?: string | null;
  onInterested: (listing: any) => void;
  onNotInterested: (listing: any) => void;
  onAboutSeller: (seller: any) => void;
  onReported?: (listingId: string) => void;
}

/**
 * Quiet Home feed post options sheet matching AccountSwitcherSheet's calm surface palette.
 * Tap anywhere on the backdrop (or hardware back) to dismiss — no Cancel or X button.
 */
export const PostOptionsSheet: React.FC<PostOptionsSheetProps> = ({
  visible,
  onClose,
  listing,
  currentSellerId = null,
  onInterested,
  onNotInterested,
  onAboutSeller,
  onReported,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [step, setStep] = useState<'menu' | 'report'>('menu');
  const [selectedReason, setSelectedReason] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const listingId = listing?.id ? String(listing.id) : '';

  useEffect(() => {
    if (visible) {
      setStep('menu');
      setSelectedReason('');
      setDetails('');
      setSubmitting(false);
    }
  }, [visible, listingId]);

  if (!visible || !listing) return null;

  const seller = listing.sellers || {
    id: listing.seller_id,
    full_name: 'Nia Seller',
    avatar_url: null,
    is_verified: false,
    location: listing.location || null,
  };

  const targetSellerId =
    seller?.id || listing.seller_id ? String(seller?.id || listing.seller_id) : null;

  const handleSubmitReport = async () => {
    if (!selectedReason || submitting || !listingId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSubmitting(true);
    const res = await submitContentReport({
      targetType: 'listing',
      targetId: listingId,
      targetSellerId,
      reporterId: currentSellerId,
      reason: selectedReason,
      details,
    });
    setSubmitting(false);
    if (!res.ok) {
      Alert.alert('Report Failed', res.error || 'Could not submit report.');
      return;
    }
    onReported?.(listingId);
    onClose();
    Alert.alert(
      'Report Received',
      'Thank you. Our Trust & Safety team will review this post.'
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 8 },
          ]}
        >
          <View style={styles.handlePill} />

          {step === 'menu' ? (
            <View>
              {/* Top quiet grouped card: 3 main options */}
              <View style={styles.groupCard}>
                <TouchableOpacity
                  style={styles.optionRow}
                  activeOpacity={0.7}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onInterested(listing);
                  }}
                >
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={21}
                    color={colors.textPrimary}
                    style={styles.optionIcon}
                  />
                  <Text style={styles.optionText}>Interested</Text>
                </TouchableOpacity>

                <View style={styles.rowDivider} />

                <TouchableOpacity
                  style={styles.optionRow}
                  activeOpacity={0.7}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onNotInterested(listing);
                  }}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={21}
                    color={colors.textPrimary}
                    style={styles.optionIcon}
                  />
                  <Text style={styles.optionText}>Not interested</Text>
                </TouchableOpacity>

                <View style={styles.rowDivider} />

                <TouchableOpacity
                  style={styles.optionRow}
                  activeOpacity={0.7}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onAboutSeller(seller);
                  }}
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={21}
                    color={colors.textPrimary}
                    style={styles.optionIcon}
                  />
                  <Text style={styles.optionText}>About this seller</Text>
                </TouchableOpacity>
              </View>

              {/* Bottom single red Report button */}
              <TouchableOpacity
                style={styles.reportCardBtn}
                activeOpacity={0.7}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setStep('report');
                }}
              >
                <Ionicons
                  name="flag-outline"
                  size={20}
                  color={colors.danger}
                  style={styles.optionIcon}
                />
                <Text style={styles.reportText}>Report</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ maxHeight: 460 }}>
              <View style={styles.subHeader}>
                <TouchableOpacity
                  onPress={() => setStep('menu')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Back"
                >
                  <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.subTitle}>Report post</Text>
                <View style={{ width: 22 }} />
              </View>

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {REPORT_REASONS.map((r) => {
                  const active = selectedReason === r.label;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      style={[
                        styles.reasonRow,
                        active && { borderColor: colors.textPrimary },
                      ]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSelectedReason(r.label);
                      }}
                      activeOpacity={0.8}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.reasonTitle}>{r.label}</Text>
                        <Text style={styles.reasonDesc}>{r.description}</Text>
                      </View>
                      <Ionicons
                        name={active ? 'radio-button-on' : 'radio-button-off'}
                        size={20}
                        color={active ? colors.textPrimary : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}

                <TextInput
                  style={styles.detailsInput}
                  placeholder="Additional details (optional)"
                  placeholderTextColor={colors.textMuted}
                  value={details}
                  onChangeText={setDetails}
                  multiline
                  maxLength={400}
                />

                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    (!selectedReason || submitting) && { opacity: 0.5 },
                  ]}
                  onPress={() => void handleSubmitReport()}
                  disabled={!selectedReason || submitting}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitBtnText}>Submit Report</Text>
                  )}
                </TouchableOpacity>
              </ScrollView>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.backdrop,
    },
    sheet: {
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: 10,
      paddingHorizontal: 18,
      borderTopWidth: isDark ? 1 : 0,
      borderColor: colors.border,
      ...Platform.select({
        ios: {
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.14,
          shadowRadius: 16,
        },
        android: {
          elevation: 14,
        },
      }),
    },
    handlePill: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 16,
    },
    groupCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      overflow: 'hidden',
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 15,
    },
    optionIcon: {
      marginRight: 14,
      width: 22,
      textAlign: 'center',
    },
    optionText: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    rowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginLeft: 52,
    },
    reportCardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 15,
      marginTop: 10,
    },
    reportText: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.danger,
    },
    subHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    subTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    reasonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 8,
    },
    reasonTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    reasonDesc: {
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 16,
    },
    detailsInput: {
      backgroundColor: colors.inputBg,
      color: colors.textPrimary,
      borderColor: colors.borderSubtle,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      minHeight: 74,
      fontSize: 13.5,
      textAlignVertical: 'top',
      marginTop: 4,
      marginBottom: 14,
    },
    submitBtn: {
      backgroundColor: colors.danger,
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    submitBtnText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '700',
    },
  });
