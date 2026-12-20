import React from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../lib/core/themeContext';

interface ContactsDisclosureModalProps {
  visible: boolean;
  onCancel: () => void;
  onAccept: () => void;
}

/**
 * Google Play Prominent Disclosure displayed BEFORE requesting OS READ_CONTACTS
 * permission, explaining clearly what contact data is accessed and why.
 */
export const ContactsDisclosureModal: React.FC<ContactsDisclosureModalProps> = ({
  visible,
  onCancel,
  onAccept,
}) => {
  const { colors } = useTheme();

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
          ]}
        >
          <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
            <Ionicons name="people-outline" size={26} color={colors.textPrimary} />
          </View>

          <Text style={[styles.title, { color: colors.textPrimary }]}>
            Find People You Know on NIA
          </Text>

          <Text style={[styles.body, { color: colors.textSecondary }]}>
            With your permission, NIA reads phone numbers from your device contacts to match you with friends and local sellers already using NIA.
          </Text>

          <View
            style={[
              styles.bulletCard,
              { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
            ]}
          >
            <View style={styles.bulletRow}>
              <Ionicons name="shield-checkmark-outline" size={17} color={colors.textPrimary} />
              <Text style={[styles.bulletText, { color: colors.textSecondary }]}>
                Phone numbers are checked solely for matching existing NIA accounts and are never stored for non-users.
              </Text>
            </View>
            <View style={styles.bulletRow}>
              <Ionicons name="options-outline" size={17} color={colors.textPrimary} />
              <Text style={[styles.bulletText, { color: colors.textSecondary }]}>
                Optional feature — you can use NIA without syncing contacts or disable it anytime in Settings.
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onAccept();
            }}
            activeOpacity={0.86}
            accessibilityLabel="Continue and allow contacts access"
          >
            <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>
              Continue
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onCancel();
            }}
            activeOpacity={0.75}
            accessibilityLabel="Not now"
          >
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Not now</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 18,
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 19.5,
    textAlign: 'center',
    marginBottom: 16,
  },
  bulletCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    marginBottom: 18,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  bulletText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  primaryBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cancelBtn: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
