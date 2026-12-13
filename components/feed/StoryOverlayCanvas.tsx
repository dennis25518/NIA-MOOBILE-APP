import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

const { width: WINDOW_WIDTH, height: WINDOW_HEIGHT } = Dimensions.get('window');

export type StoryFontId = 'classic' | 'modern' | 'signature' | 'editor' | 'poster';
export type StoryTextBgStyle = 'none' | 'solid' | 'glass' | 'invert';
export type StoryTextAlign = 'left' | 'center' | 'right';
export type StoryStickerMotion = 'pulse' | 'bounce' | 'wiggle' | 'float';

export interface StoryTextOverlay {
  id: string;
  kind: 'text';
  text: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  fontId: StoryFontId;
  color: string;
  bgStyle: StoryTextBgStyle;
  align: StoryTextAlign;
  fontSize: number;
}

export interface StoryStickerOverlay {
  id: string;
  kind: 'sticker';
  stickerId: string;
  label: string;
  emoji?: string;
  bgColor: string;
  textColor: string;
  motion: StoryStickerMotion;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  scale?: number;
}

export type StoryOverlayItem = StoryTextOverlay | StoryStickerOverlay;

export interface StoryFontPreset {
  id: StoryFontId;
  label: string;
  fontFamily?: string;
  fontWeight: TextStyle['fontWeight'];
  fontStyle?: TextStyle['fontStyle'];
  letterSpacing?: number;
  uppercase?: boolean;
}

export const STORY_FONT_PRESETS: StoryFontPreset[] = [
  {
    id: 'classic',
    label: 'Classic',
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  {
    id: 'modern',
    label: 'Modern',
    fontFamily: Platform.select({ ios: 'AvenirNext-Heavy', android: 'sans-serif-black', default: undefined }),
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  {
    id: 'signature',
    label: 'Signature',
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: undefined }),
    fontStyle: 'italic',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  {
    id: 'editor',
    label: 'Editor',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: undefined }),
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  {
    id: 'poster',
    label: 'Poster',
    fontFamily: Platform.select({ ios: 'HelveticaNeue-CondensedBlack', android: 'sans-serif-condensed', default: undefined }),
    fontWeight: '900',
    letterSpacing: 1.1,
    uppercase: true,
  },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#0F172A',
  '#FBBF24',
  '#F43F5E',
  '#10B981',
  '#38BDF8',
  '#A855F7',
  '#EC4899',
];

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return null;
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function isLightColor(hex: string): boolean {
  const rgb = hexToRgb(hex);
  if (!rgb) return true;
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return lum > 0.62;
}

export function getStoryTextAppearance(params: {
  fontId: StoryFontId;
  color: string;
  bgStyle: StoryTextBgStyle;
  align: StoryTextAlign;
  fontSize: number;
}): {
  boxStyle: ViewStyle;
  textStyle: TextStyle;
  uppercase: boolean;
} {
  const preset = STORY_FONT_PRESETS.find((f) => f.id === params.fontId) || STORY_FONT_PRESETS[0];
  const color = params.color || '#FFFFFF';

  let backgroundColor = 'transparent';
  let textColor = color;
  let paddingHorizontal = 8;
  let paddingVertical = 4;

  if (params.bgStyle === 'solid') {
    backgroundColor = color;
    textColor = isLightColor(color) ? '#0F172A' : '#FFFFFF';
    paddingHorizontal = 14;
    paddingVertical = 8;
  } else if (params.bgStyle === 'invert') {
    backgroundColor = isLightColor(color) ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
    textColor = color;
    paddingHorizontal = 14;
    paddingVertical = 8;
  } else if (params.bgStyle === 'glass') {
    backgroundColor = 'rgba(0, 0, 0, 0.56)';
    textColor = color;
    paddingHorizontal = 14;
    paddingVertical = 8;
  }

  const boxStyle: ViewStyle = {
    backgroundColor,
    borderRadius: 14,
    paddingHorizontal,
    paddingVertical,
    maxWidth: WINDOW_WIDTH - 48,
    ...(params.bgStyle === 'glass'
      ? { borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.18)' }
      : {}),
  };

  const textStyle: TextStyle = {
    fontFamily: preset.fontFamily,
    fontWeight: preset.fontWeight,
    fontStyle: preset.fontStyle || 'normal',
    letterSpacing: preset.letterSpacing ?? 0,
    fontSize: params.fontSize || 24,
    lineHeight: Math.round((params.fontSize || 24) * 1.26),
    color: textColor,
    textAlign: params.align || 'center',
    ...(params.bgStyle === 'none'
      ? {
          textShadowColor: 'rgba(0, 0, 0, 0.72)',
          textShadowOffset: { width: 0, height: 2 },
          textShadowRadius: 6,
        }
      : {}),
  };

  return {
    boxStyle,
    textStyle,
    uppercase: Boolean(preset.uppercase),
  };
}

interface OverlayNodeProps {
  item: StoryOverlayItem;
  canvasWidth: number;
  canvasHeight: number;
  editable: boolean;
  paused: boolean;
  onChange?: (updated: StoryOverlayItem) => void;
  onDelete?: (id: string) => void;
  onTapText?: (item: StoryTextOverlay) => void;
  onDragState?: (dragging: boolean, overTrash: boolean) => void;
}

const OverlayNode: React.FC<OverlayNodeProps> = ({
  item,
  canvasWidth,
  canvasHeight,
  editable,
  paused,
  onChange,
  onDelete,
  onTapText,
  onDragState,
}) => {
  const dragOffset = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const motionDriver = useRef(new Animated.Value(0)).current;
  const [itemSize, setItemSize] = useState({ width: 120, height: 48 });

  const itemRef = useRef(item);
  itemRef.current = item;
  const canvasSizeRef = useRef({ width: canvasWidth, height: canvasHeight });
  canvasSizeRef.current = { width: canvasWidth, height: canvasHeight };
  const callbacksRef = useRef({ onChange, onDelete, onTapText, onDragState });
  callbacksRef.current = { onChange, onDelete, onTapText, onDragState };
  const editableRef = useRef(editable);
  editableRef.current = editable;

  useEffect(() => {
    if (item.kind !== 'sticker' || paused) {
      motionDriver.stopAnimation();
      motionDriver.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(motionDriver, {
          toValue: 1,
          duration: item.motion === 'wiggle' ? 420 : 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(motionDriver, {
          toValue: 0,
          duration: item.motion === 'wiggle' ? 420 : 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [item.kind, item.kind === 'sticker' ? item.motion : null, paused, motionDriver]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => editableRef.current,
      onMoveShouldSetPanResponder: () => editableRef.current,
      onPanResponderGrant: () => {
        dragOffset.setValue({ x: 0, y: 0 });
        callbacksRef.current.onDragState?.(true, false);
      },
      onPanResponderMove: (_evt, gesture) => {
        dragOffset.setValue({ x: gesture.dx, y: gesture.dy });
        const cur = itemRef.current;
        const { height } = canvasSizeRef.current;
        const nextY = cur.y + gesture.dy / Math.max(height, 1);
        callbacksRef.current.onDragState?.(true, nextY > 0.79);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const cur = itemRef.current;
        const { width, height } = canvasSizeRef.current;
        const movedDist = Math.hypot(gesture.dx, gesture.dy);

        dragOffset.setValue({ x: 0, y: 0 });

        if (movedDist < 6) {
          callbacksRef.current.onDragState?.(false, false);
          if (cur.kind === 'text') {
            callbacksRef.current.onTapText?.(cur);
          } else {
            try {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch {}
            const nextScale =
              (cur.scale || 1) >= 1.18 ? 0.86 : (cur.scale || 1) <= 0.9 ? 1.0 : 1.22;
            callbacksRef.current.onChange?.({ ...cur, scale: nextScale });
          }
          return;
        }

        const nextY = cur.y + gesture.dy / Math.max(height, 1);
        callbacksRef.current.onDragState?.(false, false);

        if (nextY > 0.79) {
          try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          } catch {}
          callbacksRef.current.onDelete?.(cur.id);
          return;
        }

        const clampedX = Math.max(0.1, Math.min(0.9, cur.x + gesture.dx / Math.max(width, 1)));
        const clampedY = Math.max(0.12, Math.min(0.84, nextY));
        callbacksRef.current.onChange?.({
          ...cur,
          x: clampedX,
          y: clampedY,
        });
      },
      onPanResponderTerminate: () => {
        dragOffset.setValue({ x: 0, y: 0 });
        callbacksRef.current.onDragState?.(false, false);
      },
    })
  ).current;

  const baseLeft = item.x * canvasWidth - itemSize.width / 2;
  const baseTop = item.y * canvasHeight - itemSize.height / 2;

  const motionTransforms: any[] = [];
  if (item.kind === 'sticker') {
    const userScale = item.scale || 1;
    if (item.motion === 'pulse') {
      motionTransforms.push({
        scale: motionDriver.interpolate({
          inputRange: [0, 1],
          outputRange: [userScale, userScale * 1.08],
        }),
      });
    } else if (item.motion === 'bounce') {
      motionTransforms.push({ scale: userScale });
      motionTransforms.push({
        translateY: motionDriver.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -7],
        }),
      });
    } else if (item.motion === 'wiggle') {
      motionTransforms.push({ scale: userScale });
      motionTransforms.push({
        rotate: motionDriver.interpolate({
          inputRange: [0, 1],
          outputRange: ['-3.5deg', '3.5deg'],
        }),
      });
    } else {
      motionTransforms.push({
        scale: motionDriver.interpolate({
          inputRange: [0, 1],
          outputRange: [userScale, userScale * 1.03],
        }),
      });
      motionTransforms.push({
        translateY: motionDriver.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -5],
        }),
      });
    }
  }

  return (
    <Animated.View
      pointerEvents={editable ? 'auto' : 'none'}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setItemSize({ width, height });
        }
      }}
      style={[
        styles.overlayItem,
        {
          left: baseLeft,
          top: baseTop,
          transform: [
            { translateX: dragOffset.x },
            { translateY: dragOffset.y },
            ...motionTransforms,
          ],
        },
      ]}
      {...(editable ? panResponder.panHandlers : {})}
    >
      {item.kind === 'text' ? (
        (() => {
          const { boxStyle, textStyle, uppercase } = getStoryTextAppearance(item);
          return (
            <View style={boxStyle}>
              <Text style={textStyle}>
                {uppercase ? item.text.toUpperCase() : item.text}
              </Text>
            </View>
          );
        })()
      ) : (
        <View style={[styles.stickerPill, { backgroundColor: item.bgColor }]}>
          {Boolean(item.emoji) && <Text style={styles.stickerEmoji}>{item.emoji}</Text>}
          <Text style={[styles.stickerLabel, { color: item.textColor }]}>{item.label}</Text>
        </View>
      )}
    </Animated.View>
  );
};

interface StoryOverlayCanvasProps {
  overlays: StoryOverlayItem[];
  editable?: boolean;
  paused?: boolean;
  onChangeOverlay?: (updated: StoryOverlayItem) => void;
  onDeleteOverlay?: (id: string) => void;
  onTapText?: (item: StoryTextOverlay) => void;
  onDraggingChange?: (dragging: boolean) => void;
}

export const StoryOverlayCanvas: React.FC<StoryOverlayCanvasProps> = ({
  overlays,
  editable = false,
  paused = false,
  onChangeOverlay,
  onDeleteOverlay,
  onTapText,
  onDraggingChange,
}) => {
  const insets = useSafeAreaInsets();
  const [canvasSize, setCanvasSize] = useState({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isOverTrash, setIsOverTrash] = useState(false);

  const handleDragState = (dragging: boolean, overTrash: boolean) => {
    setIsDragging(dragging);
    setIsOverTrash(overTrash);
    onDraggingChange?.(dragging);
  };

  if ((!overlays || overlays.length === 0) && !isDragging) {
    return null;
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.canvasRoot]}
      pointerEvents="box-none"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setCanvasSize({ width, height });
        }
      }}
    >
      {overlays.map((item) => (
        <OverlayNode
          key={item.id}
          item={item}
          canvasWidth={canvasSize.width}
          canvasHeight={canvasSize.height}
          editable={editable}
          paused={paused}
          onChange={onChangeOverlay}
          onDelete={onDeleteOverlay}
          onTapText={onTapText}
          onDragState={handleDragState}
        />
      ))}

      {/* Bottom Trash Drop Zone (shown while dragging in editor) */}
      {editable && isDragging && (
        <View
          pointerEvents="none"
          style={[
            styles.trashWrap,
            { bottom: Math.max(insets.bottom, 22) + 12 },
          ]}
        >
          <View
            style={[
              styles.trashCircle,
              isOverTrash && styles.trashCircleActive,
            ]}
          >
            <Ionicons name="trash-outline" size={24} color="#FFFFFF" />
          </View>
          <Text style={styles.trashHint}>
            {isOverTrash ? 'Release to delete' : 'Drag here to remove'}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  canvasRoot: {
    zIndex: 18,
    elevation: 18,
  },
  overlayItem: {
    position: 'absolute',
  },
  stickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 6,
  },
  stickerEmoji: {
    fontSize: 17,
  },
  stickerLabel: {
    fontSize: 14.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  trashWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  trashCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trashCircleActive: {
    backgroundColor: '#EF4444',
    borderColor: '#FFFFFF',
    transform: [{ scale: 1.15 }],
  },
  trashHint: {
    marginTop: 6,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
