import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../lib/core/themeContext';

export interface CreateFlowSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelectPost: () => void;
  onSelectStory: () => void;
}

export const CreateFlowSheet: React.FC<CreateFlowSheetProps> = ({
  visible,
  onClose,
  onSelectPost,
  onSelectStory,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(220)).current;
  const isClosingRef = useRef(false);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (visible) {
      isClosingRef.current = false;
      setMounted(true);
      backdropOpacity.setValue(0);
      translateY.setValue(220);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          friction: 9,
          tension: 95,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (mounted && !isClosingRef.current) {
      isClosingRef.current = true;
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 220,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start(() => {
        isClosingRef.current = false;
        setMounted(false);
      });
    }
  }, [visible, backdropOpacity, translateY, mounted]);

  const handleClose = useCallback(() => {
    triggerHaptic();
    onClose();
  }, [onClose]);

  const handleChoosePost = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectPost();
  }, [onSelectPost]);

  const handleChooseStory = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectStory();
  }, [onSelectStory]);

  if (!mounted) return null;

  return (
    <View style={[StyleSheet.absoluteFill, styles.host]} pointerEvents="box-none">
      <TouchableWithoutFeedback onPress={handleClose}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.backdrop, opacity: backdropOpacity },
          ]}
        />
      </TouchableWithoutFeedback>

      <Animated.View
        style={[
          styles.sheetCard,
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.border,
            borderTopWidth: isDark ? 1 : 0,
            paddingBottom: Math.max(insets.bottom, 20) + 6,
            transform: [{ translateY }],
          },
        ]}
      >
        <View style={[styles.handleBar, { backgroundColor: colors.border }]} />

        <View style={styles.headerRow}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Create</Text>
          <TouchableOpacity
            style={[styles.closeBtn, { backgroundColor: colors.surface }]}
            onPress={handleClose}
            activeOpacity={0.75}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close" size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.optionsList}>
          <TouchableOpacity
            style={[
              styles.optionRow,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
              },
            ]}
            onPress={handleChoosePost}
            activeOpacity={0.82}
          >
            <View style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}>
              <Ionicons name="grid-outline" size={22} color={colors.textPrimary} />
            </View>
            <View style={styles.optionTextCol}>
              <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>Post</Text>
              <Text style={[styles.optionSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                List a product with photos or video, price & specs
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.optionRow,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
              },
            ]}
            onPress={handleChooseStory}
            activeOpacity={0.82}
          >
            <View style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}>
              <Ionicons name="sparkles-outline" size={22} color={colors.textPrimary} />
            </View>
            <View style={styles.optionTextCol}>
              <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>Story</Text>
              <Text style={[styles.optionSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                Share a quick 24-hour photo or video update
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    zIndex: 9998,
    elevation: 9998,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -6 },
        shadowOpacity: 0.16,
        shadowRadius: 16,
      },
      android: {
        elevation: 18,
      },
    }),
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsList: {
    gap: 10,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  optionIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  optionTextCol: {
    flex: 1,
    marginRight: 8,
  },
  optionTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  optionSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
  },
});
