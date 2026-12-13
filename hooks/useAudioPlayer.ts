import { useState, useEffect, useCallback } from 'react';
import { soundManager, PlaybackState, ActiveTrackInfo } from '../lib/media/soundManager';

export function useAudioPlayer() {
  const [playbackState, setPlaybackState] = useState<PlaybackState>(soundManager.getState());

  useEffect(() => {
    const unsubscribe = soundManager.subscribe((state) => {
      setPlaybackState(state);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const toggleMute = useCallback(() => {
    return soundManager.toggleMute();
  }, []);

  const toggleSpeakerForPost = useCallback((track: ActiveTrackInfo | null) => {
    return soundManager.toggleSpeakerForPost(track);
  }, []);

  const setActivePost = useCallback((track: ActiveTrackInfo | null) => {
    return soundManager.setActivePost(track);
  }, []);

  const play = useCallback(
    (url: string, trackId: string, shouldLoop: boolean = true, startPositionMillis: number = 0) => {
      return soundManager.playTrack(url, trackId, shouldLoop, startPositionMillis);
    },
    []
  );

  const pause = useCallback(() => {
    return soundManager.pauseTrack();
  }, []);

  const resume = useCallback(() => {
    return soundManager.resumeTrack();
  }, []);

  const stop = useCallback(() => {
    return soundManager.stopTrack();
  }, []);

  const seekTo = useCallback((positionMillis: number) => {
    return soundManager.seekTo(positionMillis);
  }, []);

  return {
    ...playbackState,
    isMuted: playbackState.isMuted,
    toggleMute,
    toggleSpeakerForPost,
    setActivePost,
    play,
    pause,
    resume,
    stop,
    seekTo,
  };
}
