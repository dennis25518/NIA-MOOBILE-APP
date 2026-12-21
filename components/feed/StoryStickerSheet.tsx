import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { StoryStickerMotion, StoryStickerOverlay } from './StoryOverlayCanvas';

type StickerPreset = Omit<StoryStickerOverlay, 'id' | 'kind' | 'x' | 'y'> & {
  keywords: string;
};

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const MOTION_HINTS: Record<StoryStickerMotion, string> = {
  pulse: 'Pulse',
  bounce: 'Bounce',
  wiggle: 'Wiggle',
  float: 'Float',
};

interface StoryStickerSheetProps {
  visible: boolean;
  sellerLocation?: string | null;
  onClose: () => void;
  onSelectSticker: (sticker: Omit<StoryStickerOverlay, 'id' | 'kind' | 'x' | 'y'>) => void;
}

export const StoryStickerSheet: React.FC<StoryStickerSheetProps> = ({
  visible,
  sellerLocation,
  onClose,
  onSelectSticker,
}) => {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(Math.max(0, e.endCoordinates?.height || 0));
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, [visible]);

  const presets = useMemo<StickerPreset[]>(() => {
    const now = new Date();
    const dateLabel = `${now.getDate()} ${SHORT_MONTHS[now.getMonth()] || ''}`.trim();
    const shortLocation = String(sellerLocation || 'Dar es Salaam')
      .split(',')[0]
      .trim()
      .toUpperCase();

    return [
      {
        stickerId: 'date_today',
        label: dateLabel,
        emoji: '📅',
        bgColor: '#FFFFFF',
        textColor: '#0F172A',
        motion: 'pulse',
        keywords: 'date today day calendar',
      },
      {
        stickerId: 'location_pin',
        label: shortLocation || 'DAR ES SALAAM',
        emoji: '📍',
        bgColor: '#0F172A',
        textColor: '#FFFFFF',
        motion: 'float',
        keywords: 'location city place area',
      },
      {
        stickerId: 'sound_on',
        label: 'SOUND ON',
        emoji: '🔊',
        bgColor: '#F59E0B',
        textColor: '#0F172A',
        motion: 'wiggle',
        keywords: 'sound audio volume music',
      },
      {
        stickerId: 'new_drop',
        label: 'NEW DROP',
        emoji: '🔥',
        bgColor: '#111827',
        textColor: '#FFFFFF',
        motion: 'bounce',
        keywords: 'new drop arrival fresh stock',
      },
      {
        stickerId: 'hot_deal',
        label: 'HOT DEAL',
        emoji: '⚡',
        bgColor: '#EF4444',
        textColor: '#FFFFFF',
        motion: 'pulse',
        keywords: 'hot deal discount offer promo',
      },
      {
        stickerId: 'dm_order',
        label: 'DM TO ORDER',
        emoji: '💬',
        bgColor: '#2563EB',
        textColor: '#FFFFFF',
        motion: 'float',
        keywords: 'dm order buy message chat',
      },
      {
        stickerId: 'free_delivery',
        label: 'FREE DELIVERY',
        emoji: '🚚',
        bgColor: '#059669',
        textColor: '#FFFFFF',
        motion: 'bounce',
        keywords: 'delivery shipping free boda',
      },
      {
        stickerId: 'limited_stock',
        label: 'LIMITED STOCK',
        emoji: '⏳',
        bgColor: '#D97706',
        textColor: '#FFFFFF',
        motion: 'wiggle',
        keywords: 'limited few left hurry urgent',
      },
      {
        stickerId: 'original',
        label: '100% ORIGINAL',
        emoji: '✅',
        bgColor: '#0F172A',
        textColor: '#34D399',
        motion: 'pulse',
        keywords: 'original authentic verified quality',
      },
      {
        stickerId: 'flash_sale',
        label: 'FLASH SALE',
        emoji: '💥',
        bgColor: '#EC4899',
        textColor: '#FFFFFF',
        motion: 'wiggle',
        keywords: 'flash sale offer today',
      },
      {
        stickerId: 'available_now',
        label: 'AVAILABLE NOW',
        emoji: '✨',
        bgColor: '#7C3AED',
        textColor: '#FFFFFF',
        motion: 'float',
        keywords: 'available in stock ready',
      },
      {
        stickerId: 'shop_now',
        label: 'CALL OR ORDER',
        emoji: '🛍️',
        bgColor: '#FFFFFF',
        textColor: '#0F172A',
        motion: 'bounce',
        keywords: 'shop call order bag buy',
      },
      {
        stickerId: 'react_fire',
        label: 'ON FIRE',
        emoji: '🔥',
        bgColor: 'rgba(15, 23, 42, 0.88)',
        textColor: '#FBBF24',
        motion: 'bounce',
        keywords: 'fire reaction emoji lit',
      },
      {
        stickerId: 'react_love',
        label: 'LOVE IT',
        emoji: '❤️',
        bgColor: 'rgba(15, 23, 42, 0.88)',
        textColor: '#FFFFFF',
        motion: 'pulse',
        keywords: 'love heart reaction emoji',
      },
      {
        stickerId: 'react_100',
        label: 'TOP QUALITY',
        emoji: '💯',
        bgColor: 'rgba(15, 23, 42, 0.88)',
        textColor: '#FFFFFF',
        motion: 'wiggle',
        keywords: '100 quality reaction emoji',
      },
      {
        stickerId: 'react_heart_eyes',
        label: 'MUST HAVE',
        emoji: '😍',
        bgColor: 'rgba(15, 23, 42, 0.88)',
        textColor: '#FFFFFF',
        motion: 'float',
        keywords: 'heart eyes reaction emoji',
      },
    ];
  }, [sellerLocation]);

  const filteredPresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.keywords.includes(q) ||
        (p.emoji && p.emoji.includes(q))
    );
  }, [presets, query]);

  if (!visible) return null;

  return (
    <View style={[StyleSheet.absoluteFill, styles.overlayHost]}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 20) + 6 }]}>
        <View style={styles.handle} />

        <View style={styles.headerRow}>
          <Text style={styles.title}>Stickers</Text>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        <View style={styles.searchWrap}>
          <Ionicons name="search" size={16} color="rgba(255,255,255,0.6)" style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search stickers..."
            placeholderTextColor="rgba(255,255,255,0.5)"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.6)" />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          style={styles.scrollArea}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.gridWrap,
            { paddingBottom: Platform.OS === 'ios' ? keyboardHeight + 16 : 16 },
          ]}
        >
          {filteredPresets.map((preset) => (
            <TouchableOpacity
              key={preset.stickerId}
              style={styles.gridCell}
              onPress={() => {
                try {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                } catch {}
                const { keywords: _ignored, ...stickerPayload } = preset;
                onSelectSticker(stickerPayload);
                setQuery('');
                onClose();
              }}
              activeOpacity={0.82}
            >
              <View style={[styles.stickerPreviewPill, { backgroundColor: preset.bgColor }]}>
                {Boolean(preset.emoji) && (
                  <Text style={styles.stickerEmoji}>{preset.emoji}</Text>
                )}
                <Text
                  style={[styles.stickerLabel, { color: preset.textColor }]}
                  numberOfLines={1}
                >
                  {preset.label}
                </Text>
              </View>
              <Text style={styles.motionMeta}>{MOTION_HINTS[preset.motion]}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayHost: {
    zIndex: 95,
    elevation: 95,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetCard: {
    height: '66%',
    backgroundColor: 'rgba(18, 20, 26, 0.96)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 38,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#FFFFFF',
    paddingVertical: 0,
  },
  scrollArea: {
    flex: 1,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 16,
  },
  gridCell: {
    width: '48%',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 13,
    gap: 5,
    maxWidth: '100%',
  },
  stickerEmoji: {
    fontSize: 14,
  },
  stickerLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  motionMeta: {
    marginTop: 7,
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.5)',
  },
});
