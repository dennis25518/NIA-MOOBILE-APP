import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { formatLiveTzs } from '../../lib/live/liveAuctionService';

const THUMB_SIZE = 40;
const TRACK_PADDING = 3;

interface SlideToBidBarProps {
  nextBidAmount: number;
  isLeading?: boolean;
  leadingAmount?: number;
  submitting?: boolean;
  disabled?: boolean;
  onConfirmBid: (amount: number) => void;
  onPressCustomBid?: () => void;
}

/**
 * Whatnot-style horizontal Slide-to-Bid control.
 * Prevents accidental single-tap bids while making live bidding tactile and fast.
 */
export const SlideToBidBar: React.FC<SlideToBidBarProps> = ({
  nextBidAmount,
  isLeading = false,
  leadingAmount = 0,
  submitting = false,
  disabled = false,
  onConfirmBid,
  onPressCustomBid,
}) => {
  const [trackWidth, setTrackWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const isLockedRef = useRef(false);
  const maxDragRef = useRef(1);
  const onConfirmBidRef = useRef(onConfirmBid);
  onConfirmBidRef.current = onConfirmBid;
  const nextBidAmountRef = useRef(nextBidAmount);
  nextBidAmountRef.current = nextBidAmount;
  const disabledRef = useRef(disabled || submitting);
  disabledRef.current = disabled || submitting;

  const maxDrag = Math.max(1, trackWidth - THUMB_SIZE - TRACK_PADDING * 2);
  maxDragRef.current = maxDrag;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabledRef.current && !isLockedRef.current,
        onMoveShouldSetPanResponder: (_, gs) =>
          !disabledRef.current && !isLockedRef.current && gs.dx > 6 && Math.abs(gs.dx) > Math.abs(gs.dy),
        onPanResponderGrant: () => {
          translateX.stopAnimation();
          try {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          } catch {}
        },
        onPanResponderMove: (_, gs) => {
          if (disabledRef.current || isLockedRef.current) return;
          const clamped = Math.max(0, Math.min(maxDragRef.current, gs.dx));
          translateX.setValue(clamped);
        },
        onPanResponderRelease: (_, gs) => {
          if (disabledRef.current || isLockedRef.current) {
            Animated.spring(translateX, {
              toValue: 0,
              useNativeDriver: true,
              bounciness: 6,
            }).start();
            return;
          }

          const threshold = maxDragRef.current * 0.72;
          if (gs.dx >= threshold) {
            isLockedRef.current = true;
            try {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            } catch {}
            Animated.timing(translateX, {
              toValue: maxDragRef.current,
              duration: 90,
              useNativeDriver: true,
            }).start(() => {
              onConfirmBidRef.current(nextBidAmountRef.current);
              setTimeout(() => {
                translateX.setValue(0);
                isLockedRef.current = false;
              }, 260);
            });
          } else {
            Animated.spring(translateX, {
              toValue: 0,
              useNativeDriver: true,
              speed: 22,
              bounciness: 6,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 22,
            bounciness: 6,
          }).start();
        },
      }),
    [translateX]
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== trackWidth) {
      setTrackWidth(w);
    }
  };

  if (isLeading && !submitting) {
    return (
      <View style={styles.row}>
        <View style={styles.leadingPill}>
          <Ionicons name="checkmark-circle" size={18} color="#10B981" />
          <Text style={styles.leadingText} numberOfLines={1}>
            You&apos;re leading · {formatLiveTzs(leadingAmount || nextBidAmount)}
          </Text>
        </View>
        {onPressCustomBid && (
          <TouchableOpacity
            style={styles.customBtn}
            onPress={() => {
              try {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              } catch {}
              onPressCustomBid();
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.customBtnText}>Raise</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <View
        style={[styles.track, (disabled || submitting) && styles.trackDisabled]}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.labelWrap,
            {
              opacity: translateX.interpolate({
                inputRange: [0, Math.max(1, maxDrag * 0.65)],
                outputRange: [1, 0.15],
                extrapolate: 'clamp',
              }),
            },
          ]}
        >
          {submitting ? (
            <View style={styles.submittingRow}>
              <ActivityIndicator size="small" color="#111827" />
              <Text style={styles.labelText}>Placing bid...</Text>
            </View>
          ) : (
            <Text style={styles.labelText} numberOfLines={1}>
              Bid {formatLiveTzs(nextBidAmount)}
            </Text>
          )}
        </Animated.View>

        <Animated.View
          style={[
            styles.thumb,
            {
              transform: [{ translateX }],
            },
          ]}
        >
          <Ionicons name="arrow-forward" size={19} color="#FFFFFF" />
        </Animated.View>
      </View>

      {onPressCustomBid && (
        <TouchableOpacity
          style={styles.customBtn}
          disabled={disabled || submitting}
          onPress={() => {
            try {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch {}
            onPressCustomBid();
          }}
          activeOpacity={0.8}
        >
          <Text style={styles.customBtnText}>Custom</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  track: {
    flex: 1,
    height: THUMB_SIZE + TRACK_PADDING * 2,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    padding: TRACK_PADDING,
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  trackDisabled: {
    opacity: 0.6,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 4,
  },
  labelWrap: {
    position: 'absolute',
    left: THUMB_SIZE + 8,
    right: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submittingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  labelText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.2,
  },
  customBtn: {
    height: THUMB_SIZE + TRACK_PADDING * 2,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  leadingPill: {
    flex: 1,
    height: THUMB_SIZE + TRACK_PADDING * 2,
    borderRadius: 999,
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.55)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 6,
  },
  leadingText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
  },
});
