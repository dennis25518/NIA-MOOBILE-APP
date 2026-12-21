import React, { useEffect, useMemo, useState } from 'react';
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
import * as Notifications from 'expo-notifications';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

export const PERMISSIONS_PROMPTED_KEY = '@nia_permissions_prompted_v1';

interface PermissionsSetupModalProps {
  visible: boolean;
  onClose: () => void;
}

type PermissionKey = 'photos' | 'camera' | 'notifications';

interface PermissionStepDef {
  key: PermissionKey;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel: string;
}

const PERMISSION_STEPS: PermissionStepDef[] = [
  {
    key: 'photos',
    icon: 'images-outline',
    title: 'Allow Photos & Media',
    description: 'Upload product photos, stories, and your profile picture.',
    actionLabel: 'Allow Photos',
  },
  {
    key: 'camera',
    icon: 'camera-outline',
    title: 'Allow Camera',
    description: 'Take product shots, go live, and capture stories.',
    actionLabel: 'Allow Camera',
  },
  {
    key: 'notifications',
    icon: 'notifications-outline',
    title: 'Stay Updated',
    description: 'Get instant alerts for new orders, followers, and calls.',
    actionLabel: 'Allow Notifications',
  },
];

export const PermissionsSetupModal: React.FC<PermissionsSetupModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [pendingSteps, setPendingSteps] = useState<PermissionStepDef[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [isChecking, setIsChecking] = useState(false);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPendingSteps([]);
      setStepIndex(0);
      setIsChecking(false);
      setRequesting(false);
      return;
    }

    let active = true;
    setIsChecking(true);

    (async () => {
      try {
        const [mediaStatus, cameraStatus, notifStatus] = await Promise.all([
          ImagePicker.getMediaLibraryPermissionsAsync(),
          ImagePicker.getCameraPermissionsAsync(),
          Notifications.getPermissionsAsync(),
        ]);

        if (!active) return;

        const needed: PermissionStepDef[] = [];
        if (mediaStatus.status !== 'granted') {
          needed.push(PERMISSION_STEPS[0]);
        }
        if (cameraStatus.status !== 'granted') {
          needed.push(PERMISSION_STEPS[1]);
        }
        if (notifStatus.status !== 'granted') {
          needed.push(PERMISSION_STEPS[2]);
        }

        if (needed.length === 0) {
          await AsyncStorage.setItem(PERMISSIONS_PROMPTED_KEY, 'true').catch(() => {});
          if (active) {
            setIsChecking(false);
            onClose();
          }
          return;
        }

        setPendingSteps(needed);
        setStepIndex(0);
        setIsChecking(false);
      } catch (err) {
        console.warn('[PermissionsSetupModal] check error:', err);
        if (active) {
          setPendingSteps(PERMISSION_STEPS);
          setStepIndex(0);
          setIsChecking(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [visible, onClose]);

  const triggerHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const finishAndClose = async () => {
    await AsyncStorage.setItem(PERMISSIONS_PROMPTED_KEY, 'true').catch(() => {});
    onClose();
  };

  const advanceOrClose = async () => {
    if (stepIndex + 1 < pendingSteps.length) {
      setStepIndex((prev) => prev + 1);
    } else {
      await finishAndClose();
    }
  };

  const currentStep = pendingSteps[stepIndex];

  const handleAllowCurrent = async () => {
    if (!currentStep || requesting) return;
    triggerHaptic();
    setRequesting(true);
    try {
      if (currentStep.key === 'photos') {
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      } else if (currentStep.key === 'camera') {
        await ImagePicker.requestCameraPermissionsAsync();
      } else if (currentStep.key === 'notifications') {
        await Notifications.requestPermissionsAsync();
      }
    } catch (err) {
      console.warn(`[PermissionsSetupModal] ${currentStep.key} request error:`, err);
    } finally {
      setRequesting(false);
      await advanceOrClose();
    }
  };

  const handleNotNow = async () => {
    if (requesting) return;
    triggerHaptic();
    await advanceOrClose();
  };

  if (!visible || isChecking || !currentStep) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        void handleNotNow();
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {pendingSteps.length > 1 && (
            <Text style={styles.stepCounter}>
              {stepIndex + 1} of {pendingSteps.length}
            </Text>
          )}

          <View style={styles.badgeCircle}>
            <Ionicons name={currentStep.icon} size={28} color={colors.textPrimary} />
          </View>

          <Text style={styles.title}>{currentStep.title}</Text>
          <Text style={styles.subtitle}>{currentStep.description}</Text>

          <TouchableOpacity
            style={[styles.primaryBtn, requesting && { opacity: 0.7 }]}
            onPress={() => {
              void handleAllowCurrent();
            }}
            disabled={requesting}
            activeOpacity={0.88}
          >
            {requesting ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Text style={styles.primaryBtnText}>{currentStep.actionLabel}</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipBtn}
            onPress={() => {
              void handleNotNow();
            }}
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
      maxWidth: 380,
      backgroundColor: colors.cardBg,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 24,
      paddingTop: 26,
      paddingBottom: 16,
    },
    stepCounter: {
      position: 'absolute',
      top: 18,
      right: 22,
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    badgeCircle: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
      marginBottom: 16,
    },
    title: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: 8,
    },
    subtitle: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: 24,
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
