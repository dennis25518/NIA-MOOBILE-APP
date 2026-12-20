import React, { useEffect, useState } from 'react';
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
import { useTheme } from '../../lib/core/themeContext';
import { blockSeller } from '../../lib/auth/blockService';
import { REPORT_REASONS, ReportTargetType, submitContentReport } from '../../lib/safety/reportService';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';

interface SafetyActionsSheetProps {
  visible: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetSellerId?: string | null;
  targetSellerName?: string | null;
  currentSellerId?: string | null;
  inline?: boolean;
  onBlockedSeller?: (sellerId: string) => void;
  onReported?: () => void;
}

export const SafetyActionsSheet: React.FC<SafetyActionsSheetProps> = ({
  visible,
  onClose,
  targetType,
  targetId,
  targetSellerId = null,
  targetSellerName = null,
  currentSellerId = null,
  inline = false,
  onBlockedSeller,
  onReported,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const [step, setStep] = useState<'menu' | 'report' | 'confirm_block'>('menu');
  const [selectedReason, setSelectedReason] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setStep('menu');
      setSelectedReason('');
      setDetails('');
      setSubmitting(false);
    }
  }, [visible, targetId]);

  if (!visible) return null;

  const displayName = sanitizeDisplayName(targetSellerName, 'this user');
  const canBlock =
    Boolean(currentSellerId) &&
    Boolean(targetSellerId) &&
    String(currentSellerId) !== String(targetSellerId);

  const itemNoun =
    targetType === 'story'
      ? 'story'
      : targetType === 'profile'
      ? 'account'
      : targetType === 'comment'
      ? 'comment'
      : 'post';

  const handleSubmitReport = async () => {
    if (!selectedReason || submitting) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSubmitting(true);
    const res = await submitContentReport({
      targetType,
      targetId,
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
    onReported?.();
    onClose();
    Alert.alert(
      'Report Received',
      `Thank you. Our Trust & Safety team will review this ${itemNoun}.`
    );
  };

  const handleConfirmBlock = async () => {
    if (!canBlock || submitting) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSubmitting(true);
    const res = await blockSeller(String(currentSellerId), String(targetSellerId));
    setSubmitting(false);
    if (!res.ok) {
      Alert.alert('Block Failed', res.error || 'Could not block this user.');
      return;
    }
    onBlockedSeller?.(String(targetSellerId));
    onClose();
  };

  const sheetBody = (
    <View style={styles.overlay}>
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: colors.backdrop }]}
        activeOpacity={1}
        onPress={onClose}
      />

      <View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 18) + 8,
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.border }]} />

        {step === 'menu' && (
          <View style={styles.menuList}>
            <TouchableOpacity
              style={[styles.actionRow, { backgroundColor: colors.surface }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setStep('report');
              }}
              activeOpacity={0.82}
              accessibilityLabel={`Report ${itemNoun}`}
            >
              <Ionicons name="flag-outline" size={20} color="#EF4444" />
              <Text style={[styles.actionLabel, { color: '#EF4444' }]}>
                Report {itemNoun}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>

            {canBlock && (
              <TouchableOpacity
                style={[styles.actionRow, { backgroundColor: colors.surface }]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setStep('confirm_block');
                }}
                activeOpacity={0.82}
                accessibilityLabel={`Block ${displayName}`}
              >
                <Ionicons name="ban-outline" size={20} color="#EF4444" />
                <Text style={[styles.actionLabel, { color: '#EF4444' }]}>
                  Block {displayName}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.cancelBtn, { borderColor: colors.borderSubtle }]}
              onPress={onClose}
              activeOpacity={0.8}
              accessibilityLabel="Cancel"
            >
              <Text style={[styles.cancelText, { color: colors.textPrimary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {step === 'report' && (
          <View style={{ maxHeight: 480 }}>
            <View style={styles.subHeader}>
              <TouchableOpacity
                onPress={() => setStep('menu')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Back"
              >
                <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={[styles.subTitle, { color: colors.textPrimary }]}>
                Report {itemNoun}
              </Text>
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
                      {
                        backgroundColor: colors.surface,
                        borderColor: active ? colors.textPrimary : colors.borderSubtle,
                      },
                    ]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setSelectedReason(r.label);
                    }}
                    activeOpacity={0.82}
                  >
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <Text style={[styles.reasonTitle, { color: colors.textPrimary }]}>
                        {r.label}
                      </Text>
                      <Text style={[styles.reasonDesc, { color: colors.textSecondary }]}>
                        {r.description}
                      </Text>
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
                style={[
                  styles.detailsInput,
                  {
                    backgroundColor: colors.inputBg,
                    color: colors.textPrimary,
                    borderColor: colors.borderSubtle,
                  },
                ]}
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
                  { backgroundColor: '#EF4444', opacity: !selectedReason || submitting ? 0.5 : 1 },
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

        {step === 'confirm_block' && (
          <View style={styles.confirmBox}>
            <View style={[styles.blockIconCircle, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
              <Ionicons name="ban" size={26} color="#EF4444" />
            </View>
            <Text style={[styles.confirmTitle, { color: colors.textPrimary }]}>
              Block {displayName}?
            </Text>
            <Text style={[styles.confirmSub, { color: colors.textSecondary }]}>
              They will no longer be able to call you or appear in your feed, stories, or search results. You can unblock anytime in Settings.
            </Text>
            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: '#EF4444' }]}
              onPress={() => void handleConfirmBlock()}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.submitBtnText}>Block</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.cancelBtn, { borderColor: colors.borderSubtle, marginTop: 10 }]}
              onPress={() => setStep('menu')}
              disabled={submitting}
            >
              <Text style={[styles.cancelText, { color: colors.textPrimary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );

  if (inline) {
    return <View style={styles.inlineHost}>{sheetBody}</View>;
  }

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {sheetBody}
    </Modal>
  );
};

const styles = StyleSheet.create({
  inlineHost: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9999,
    elevation: 9999,
  },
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
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.16,
        shadowRadius: 14,
      },
      android: {
        elevation: 18,
      },
    }),
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 14,
  },
  menuList: {
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  actionLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '700',
  },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  subTitle: {
    fontSize: 16.5,
    fontWeight: '800',
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 8,
  },
  reasonTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  reasonDesc: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  detailsInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 14,
    marginTop: 4,
    marginBottom: 14,
  },
  submitBtn: {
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
  confirmBox: {
    alignItems: 'center',
    paddingTop: 6,
  },
  blockIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 8,
  },
  confirmSub: {
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 18,
    paddingHorizontal: 8,
  },
});
