import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Platform,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export interface CenteredSuccessHudProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  iconBgColor?: string;
  buttonText?: string;
  autoDismissMs?: number;
  inline?: boolean;
  onDismiss: () => void;
}

export const CenteredSuccessHud: React.FC<CenteredSuccessHudProps> = ({
  visible,
  title,
  subtitle,
  iconName = 'checkmark-circle',
  iconColor = '#059669',
  iconBgColor = 'rgba(5, 150, 105, 0.14)',
  buttonText = 'Done',
  autoDismissMs,
  inline = false,
  onDismiss,
}) => {
  const { colors, isDark } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.9)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDismissingRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const clearDismissTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissNow = useCallback(() => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;
    clearDismissTimer();

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.94,
        duration: 160,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setMounted(false);
      onDismissRef.current();
    });
  }, [clearDismissTimer, opacity, scale]);

  const handleDonePress = useCallback(() => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    dismissNow();
  }, [dismissNow]);

  useEffect(() => {
    if (visible) {
      clearDismissTimer();
      isDismissingRef.current = false;
      setMounted(true);
      opacity.setValue(0);
      scale.setValue(0.9);

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 8,
          tension: 120,
          useNativeDriver: true,
        }),
      ]).start();

      if (typeof autoDismissMs === 'number' && autoDismissMs > 0) {
        timerRef.current = setTimeout(() => {
          dismissNow();
        }, autoDismissMs);
      }
    } else if (mounted && !isDismissingRef.current) {
      clearDismissTimer();
      setMounted(false);
    }

    return () => {
      clearDismissTimer();
    };
  }, [visible, autoDismissMs, clearDismissTimer, dismissNow, opacity, scale, mounted]);

  if (!mounted) return null;

  const hudBody = (
    <TouchableWithoutFeedback onPress={dismissNow}>
      <Animated.View
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.backdrop,
            opacity,
          },
        ]}
      >
        <TouchableWithoutFeedback>
          <Animated.View
            style={[
              styles.hudCard,
              {
                backgroundColor: colors.surfaceElevated,
                borderWidth: isDark ? 1 : 0,
                borderColor: colors.border,
                transform: [{ scale }],
              },
            ]}
          >
            <View style={[styles.iconCircle, { backgroundColor: iconBgColor }]}>
              <Ionicons name={iconName} size={28} color={iconColor} />
            </View>

            <Text style={[styles.titleText, { color: colors.textPrimary }]}>{title}</Text>

            {Boolean(subtitle) && (
              <Text style={[styles.subtitleText, { color: colors.textSecondary }]}>
                {subtitle}
              </Text>
            )}

            <TouchableOpacity
              style={[styles.doneBtn, { backgroundColor: colors.primaryBg }]}
              onPress={handleDonePress}
              activeOpacity={0.84}
            >
              <Text style={[styles.doneBtnText, { color: colors.primaryText }]}>
                {buttonText}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </TouchableWithoutFeedback>
      </Animated.View>
    </TouchableWithoutFeedback>
  );

  if (inline) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.inlineHost]} pointerEvents="box-none">
        {hudBody}
      </View>
    );
  }

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={dismissNow}>
      {hudBody}
    </Modal>
  );
};

const styles = StyleSheet.create({
  inlineHost: {
    zIndex: 10000,
    elevation: 10000,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  hudCard: {
    width: Math.min(SCREEN_WIDTH - 48, 310),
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
  iconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 7,
  },
  subtitleText: {
    fontSize: 13.5,
    lineHeight: 19.5,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 6,
  },
  doneBtn: {
    width: '100%',
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
