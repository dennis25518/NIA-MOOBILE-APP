import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { MusicTrack } from '../../lib/media/musicService';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';

interface FeedSoundPillProps {
  track?: MusicTrack | null;
  listingId: string;
}

export const FeedSoundPill: React.FC<FeedSoundPillProps> = ({ track, listingId }) => {
  if (!track || !track.previewUrl) return null;

  const { trackId: playingTrackId, isPlaying, play, pause } = useAudioPlayer();
  const isThisPlaying = playingTrackId === `feed_${listingId}` && isPlaying;

  const handleToggleSound = (e: any) => {
    e.stopPropagation?.();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (isThisPlaying) {
      pause();
    } else {
      play(track.previewUrl, `feed_${listingId}`, true);
    }
  };

  return (
    <TouchableOpacity
      style={[styles.container, isThisPlaying && styles.containerPlaying]}
      onPress={handleToggleSound}
      activeOpacity={0.85}
    >
      <View style={[styles.iconWrap, isThisPlaying && styles.iconWrapPlaying]}>
        <Ionicons
          name={isThisPlaying ? 'volume-high' : 'volume-mute'}
          size={13}
          color={isThisPlaying ? '#000000' : '#FFFFFF'}
        />
      </View>
      <Text style={[styles.titleText, isThisPlaying && styles.titleTextPlaying]} numberOfLines={1}>
        {track.artist} • {track.title}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 20,
    maxWidth: 240,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  containerPlaying: {
    backgroundColor: '#FFFFFF',
    borderColor: '#000000',
    borderWidth: 1.5,
  },
  iconWrap: {
    marginRight: 6,
  },
  iconWrapPlaying: {
    marginRight: 6,
  },
  titleText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  titleTextPlaying: {
    color: '#000000',
  },
});
