import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { MusicTrack } from '../../lib/media/musicService';

interface StoryMusicPillProps {
  track: MusicTrack;
  onPress?: () => void;
  onRemove?: () => void;
  maxWidth?: number;
  containerStyle?: StyleProp<ViewStyle>;
}

export const StoryMusicPill: React.FC<StoryMusicPillProps> = ({
  track,
  onPress,
  onRemove,
  maxWidth = 196,
  containerStyle,
}) => {
  const scrollX = useRef(new Animated.Value(0)).current;
  const [trackWidth, setTrackWidth] = useState(0);
  const label = `${track.title || 'Track'} · ${track.artist || 'Artist'}`;

  useEffect(() => {
    scrollX.stopAnimation();
    scrollX.setValue(0);

    if (trackWidth <= 0) return;

    const travelDistance = Math.max(trackWidth + 28, 120);
    const durationMs = Math.max(4200, Math.round(travelDistance * 32));

    const loop = Animated.loop(
      Animated.timing(scrollX, {
        toValue: -travelDistance,
        duration: durationMs,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();

    return () => {
      loop.stop();
    };
  }, [label, trackWidth, scrollX]);

  return (
    <TouchableOpacity
      style={[styles.pill, { width: maxWidth }, containerStyle]}
      onPress={onPress}
      activeOpacity={0.85}
      disabled={!onPress}
    >
      {track.artwork ? (
        <Image
          source={{ uri: track.artwork }}
          style={styles.artworkImg}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : (
        <View style={styles.artworkFallback}>
          <Ionicons name="musical-notes" size={12} color="#FFFFFF" />
        </View>
      )}

      <View style={styles.marqueeClip}>
        <Animated.View
          style={[
            styles.marqueeRow,
            { transform: [{ translateX: scrollX }] },
          ]}
        >
          <Text
            style={styles.songText}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0 && Math.abs(w - trackWidth) > 2) {
                setTrackWidth(w);
              }
            }}
          >
            {label}
          </Text>
          <Text style={styles.songSpacer}>{'      •      '}</Text>
          <Text style={styles.songText}>{label}</Text>
        </Animated.View>
      </View>

      {onRemove && (
        <TouchableOpacity
          onPress={onRemove}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
          style={styles.removeBtn}
        >
          <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.8)" />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  pill: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    borderRadius: 18,
    paddingLeft: 6,
    paddingRight: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  artworkImg: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginRight: 7,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  artworkFallback: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginRight: 7,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  marqueeClip: {
    flex: 1,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  marqueeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 900,
  },
  songText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  songSpacer: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
  },
  removeBtn: {
    marginLeft: 6,
  },
});
