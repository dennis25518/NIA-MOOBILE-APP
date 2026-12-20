import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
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
  onSelectVideo?: () => void;
  onSelectStory: () => void;
  onSelectLive?: () => void;
}

export const CreateFlowSheet: React.FC<CreateFlowSheetProps> = ({
  visible,
  onClose,
  onSelectPost,
  onSelectVideo,
  onSelectStory,
  onSelectLive,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(220)).current;
  const isClosingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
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

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const handleClose = useCallback(() => {
    triggerHaptic();
    onClose();
  }, [onClose]);

  const handleChoosePost = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectPost();
  }, [onSelectPost]);

  const handleChooseVideo = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectVideo?.();
  }, [onSelectVideo]);

  const handleChooseStory = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectStory();
  }, [onSelectStory]);

  const handleChooseLive = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onSelectLive?.();
  }, [onSelectLive]);

  if (!mounted) return null;

  return (
    <View style={styles.host} pointerEvents="box-none">
      <TouchableWithoutFeedback onPress={handleClose}>
        <Animated.View
          style={[
            styles.backdrop,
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
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Create
          </Text>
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
            onPress={handleChooseLive}
            activeOpacity={0.82}
          >
            <View
              style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}
            >
              <Ionicons name="radio" size={22} color={colors.textPrimary} />
            </View>
            <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>
              Live
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </TouchableOpacity>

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
            <View
              style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}
            >
              <Ionicons name="images-outline" size={21} color={colors.textPrimary} />
            </View>
            <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>
              Post
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.optionRow,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
              },
            ]}
            onPress={handleChooseVideo}
            activeOpacity={0.82}
          >
            <View
              style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}
            >
              <Ionicons name="videocam-outline" size={22} color={colors.textPrimary} />
            </View>
            <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>
              Video
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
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
            <View
              style={[styles.optionIconBox, { backgroundColor: colors.iconBg }]}
            >
              <Ionicons name="add-circle" size={23} color={colors.textPrimary} />
            </View>
            <Text style={[styles.optionTitle, { color: colors.textPrimary }]}>
              Story
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9998,
    elevation: 9998,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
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
    justifyContent: 'center',
    marginBottom: 22,
    paddingHorizontal: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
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
    paddingVertical: 12,
  },
  optionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  optionTitle: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '700',
  },
});
