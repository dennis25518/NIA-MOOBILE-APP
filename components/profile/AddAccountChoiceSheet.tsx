import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import { MAX_SAVED_ACCOUNTS } from '../../lib/auth/accountVault';

interface AddAccountChoiceSheetProps {
  visible: boolean;
  onClose: () => void;
  savedAccountsCount: number;
  onSelectExisting: () => void;
  onSelectCreate: () => void;
}

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  try {
    Haptics.impactAsync(style);
  } catch {}
};

export const AddAccountChoiceSheet: React.FC<AddAccountChoiceSheetProps> = ({
  visible,
  onClose,
  savedAccountsCount,
  onSelectExisting,
  onSelectCreate,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [isMounted, setIsMounted] = useState(visible);
  const backdropAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const sheetAnim = useRef(new Animated.Value(visible ? 0 : 280)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
      setIsMounted(true);
      backdropAnim.setValue(0);
      sheetAnim.setValue(280);
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 190,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetAnim, {
          toValue: 0,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (isMounted) {
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 150,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetAnim, {
          toValue: 280,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
        }
      });
    }
  }, [visible, backdropAnim, sheetAnim, isMounted]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  if (!isMounted) return null;

  const isAtLimit = savedAccountsCount >= MAX_SAVED_ACCOUNTS;

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <TouchableWithoutFeedback
        onPress={() => {
          triggerHaptic();
          onClose();
        }}
      >
        <Animated.View
          style={[
            styles.backdrop,
            { opacity: backdropAnim },
          ]}
        />
      </TouchableWithoutFeedback>

      <Animated.View
        style={[
          styles.sheet,
          {
            paddingBottom: Math.max(insets.bottom, 16) + 12,
            transform: [{ translateY: sheetAnim }],
          },
        ]}
      >
        <View style={styles.handlePill} />

        <Text style={styles.titleText}>Add account</Text>

        {isAtLimit ? (
          <View style={styles.limitContainer}>
            <Text style={styles.limitMessage}>
              Up to {MAX_SAVED_ACCOUNTS} accounts can be signed in on this device.
            </Text>
            <TouchableOpacity
              style={styles.primaryPillBtn}
              activeOpacity={0.85}
              onPress={() => {
                triggerHaptic();
                onClose();
              }}
            >
              <Text style={styles.primaryPillBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.buttonsStack}>
            <TouchableOpacity
              style={styles.primaryPillBtn}
              activeOpacity={0.85}
              onPress={() => {
                triggerHaptic();
                onClose();
                onSelectExisting();
              }}
            >
              <Text style={styles.primaryPillBtnText}>Log in to existing account</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryPillBtn}
              activeOpacity={0.85}
              onPress={() => {
                triggerHaptic();
                onClose();
                onSelectCreate();
              }}
            >
              <Text style={styles.secondaryPillBtnText}>Create new account</Text>
            </TouchableOpacity>
          </View>
        )}
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    overlayRoot: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 350,
      elevation: 350,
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
          shadowOpacity: 0.16,
          shadowRadius: 16,
        },
        android: {
          elevation: 16,
        },
      }),
    },
    handlePill: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 18,
    },
    titleText: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      letterSpacing: -0.3,
      marginBottom: 22,
    },
    buttonsStack: {
      gap: 12,
    },
    primaryPillBtn: {
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryPillBtnText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    secondaryPillBtn: {
      height: 50,
      borderRadius: 25,
      backgroundColor: colors.bg,
      borderWidth: 1.5,
      borderColor: colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryPillBtnText: {
      fontSize: 15.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    limitContainer: {
      gap: 16,
    },
    limitMessage: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
    },
  });
