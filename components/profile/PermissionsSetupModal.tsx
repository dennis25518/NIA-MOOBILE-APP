import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as Contacts from 'expo-contacts';
import * as Notifications from 'expo-notifications';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

export const PERMISSIONS_PROMPTED_KEY = '@nia_permissions_prompted_v1';

interface PermissionsSetupModalProps {
  visible: boolean;
  onClose: () => void;
}

const PERMISSION_ITEMS: Array<{
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}> = [
  {
    key: 'photos',
    icon: 'images-outline',
    title: 'Photos & Media',
    description: 'Upload product photos, stories, and your profile picture.',
  },
  {
    key: 'camera',
    icon: 'camera-outline',
    title: 'Camera',
    description: 'Take live product shots and quick verification selfies.',
  },
  {
    key: 'contacts',
    icon: 'people-outline',
    title: 'Contacts',
    description: 'Find friends and sellers you already know on NIA.',
  },
  {
    key: 'notifications',
    icon: 'notifications-outline',
    title: 'Push Notifications',
    description: 'Get instant alerts for new orders, followers, reviews, and wallet top-ups.',
  },
];

export const PermissionsSetupModal: React.FC<PermissionsSetupModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [requesting, setRequesting] = useState(false);

  const triggerHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const markPromptedAndClose = async () => {
    await AsyncStorage.setItem(PERMISSIONS_PROMPTED_KEY, 'true').catch(() => {});
    onClose();
  };

  const handleAllowAll = async () => {
    if (requesting) return;
    triggerHaptic();
    setRequesting(true);
    try {
      const mediaStatus = await ImagePicker.getMediaLibraryPermissionsAsync();
      if (mediaStatus.status !== 'granted') {
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      }

      const cameraStatus = await ImagePicker.getCameraPermissionsAsync();
      if (cameraStatus.status !== 'granted') {
        await ImagePicker.requestCameraPermissionsAsync();
      }

      const contactsStatus = await Contacts.getPermissionsAsync();
      if (contactsStatus.status !== 'granted') {
        await Contacts.requestPermissionsAsync();
      }

      const notifStatus = await Notifications.getPermissionsAsync();
      if (notifStatus.status !== 'granted') {
        await Notifications.requestPermissionsAsync();
      }
    } catch (err) {
      console.warn('[PermissionsSetupModal] request error:', err);
    } finally {
      setRequesting(false);
      await markPromptedAndClose();
    }
  };

  const handleSkip = async () => {
    if (requesting) return;
    triggerHaptic();
    await markPromptedAndClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleSkip}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.badgeCircle}>
            <Ionicons name="shield-checkmark-outline" size={28} color={colors.textPrimary} />
          </View>

          <Text style={styles.title}>Enable Permissions</Text>
          <Text style={styles.subtitle}>
            Allow access once so posting, stories, and finding friends work smoothly without interruptions.
          </Text>

          <View style={styles.list}>
            {PERMISSION_ITEMS.map((item) => (
              <View key={item.key} style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons name={item.icon} size={20} color={colors.textPrimary} />
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                  <Text style={styles.rowDesc}>{item.description}</Text>
                </View>
              </View>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, requesting && { opacity: 0.7 }]}
            onPress={handleAllowAll}
            disabled={requesting}
            activeOpacity={0.88}
          >
            {requesting ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Text style={styles.primaryBtnText}>Allow & Continue</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipBtn}
            onPress={handleSkip}
            disabled={requesting}
            activeOpacity={0.7}
          >
            <Text style={styles.skipBtnText}>Not now</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.backdrop,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 22,
    },
    card: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: colors.cardBg,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 22,
      paddingTop: 26,
      paddingBottom: 18,
    },
    badgeCircle: {
      width: 54,
      height: 54,
      borderRadius: 27,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
      marginBottom: 14,
    },
    title: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: 6,
    },
    subtitle: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 20,
    },
    list: {
      gap: 12,
      marginBottom: 22,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      paddingVertical: 11,
      paddingHorizontal: 12,
      gap: 12,
    },
    iconBox: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
    },
    rowTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    rowDesc: {
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 16.5,
    },
    primaryBtn: {
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.primaryText,
    },
    skipBtn: {
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 4,
    },
    skipBtnText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
  });
}
