import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  TouchableWithoutFeedback,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export interface CenteredConfirmDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  avatarUrl?: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  inline?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const CenteredConfirmDialog: React.FC<CenteredConfirmDialogProps> = ({
  visible,
  title,
  message,
  avatarUrl,
  iconName,
  iconColor = '#EF4444',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isDestructive = true,
  inline = false,
  onConfirm,
  onCancel,
}) => {
  const { colors, isDark } = useTheme();
  if (!visible) return null;

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const handleConfirm = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    onConfirm();
  };

  const handleCancel = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    onCancel();
  };

  const dialogBody = (
    <TouchableWithoutFeedback onPress={handleCancel}>
      <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
        <TouchableWithoutFeedback>
          <View
            style={[
              styles.dialogCard,
              {
                backgroundColor: colors.surfaceElevated,
                borderWidth: isDark ? 1 : 0,
                borderColor: colors.border,
              },
            ]}
          >
            {/* Optional Top Avatar or Icon */}
            {avatarUrl ? (
              <View style={styles.avatarWrap}>
                <Image source={{ uri: avatarUrl }} style={styles.avatarImg} contentFit="cover" />
              </View>
            ) : iconName ? (
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: isDestructive ? colors.dangerBg : colors.iconBg },
                ]}
              >
                <Ionicons name={iconName} size={28} color={iconColor} />
              </View>
            ) : null}

            {/* Title & Message */}
            <Text style={[styles.titleText, { color: colors.textPrimary }]}>{title}</Text>
            {Boolean(message) && (
              <Text style={[styles.messageText, { color: colors.textSecondary }]}>{message}</Text>
            )}

            {/* Action Buttons: Horizontal row with Cancel on the left and Confirm/Discard on the right */}
            <View style={styles.buttonsRow}>
              <TouchableOpacity
                style={[
                  styles.cancelBtn,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
                onPress={handleCancel}
                activeOpacity={0.8}
              >
                <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>
                  {cancelText}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.confirmBtn,
                  isDestructive
                    ? styles.confirmBtnDestructive
                    : { backgroundColor: colors.primaryBg },
                ]}
                onPress={handleConfirm}
                activeOpacity={0.82}
              >
                <Text
                  style={[
                    styles.confirmBtnText,
                    !isDestructive && { color: colors.primaryText },
                  ]}
                >
                  {confirmText}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableWithoutFeedback>
      </View>
    </TouchableWithoutFeedback>
  );

  if (inline) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 9999,
          elevation: 9999,
        }}
      >
        {dialogBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleCancel}
    >
      {dialogBody}
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  dialogCard: {
    width: Math.min(SCREEN_WIDTH - 48, 330),
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingTop: 26,
    paddingBottom: 18,
    paddingHorizontal: 22,
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.22,
        shadowRadius: 20,
      },
      android: {
        elevation: 12,
      },
    }),
  },
  avatarWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    overflow: 'hidden',
    backgroundColor: '#F1F5F9',
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#E2E8F0',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.3,
  },
  messageText: {
    fontSize: 13.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  buttonsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  confirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnDestructive: {
    backgroundColor: '#EF4444',
  },
  confirmBtnPrimary: {
    backgroundColor: '#0F172A',
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
