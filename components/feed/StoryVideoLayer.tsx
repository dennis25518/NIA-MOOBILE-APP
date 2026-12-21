import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useEventListener } from 'expo';
import { VideoView } from 'expo-video';
import { Image } from 'expo-image';
import {
  allocateVideoOwnerId,
  getOrCreatePooledEntry,
  registerVideoOwner,
  subscribePoolEntry,
  unregisterVideoOwner,
  updateVideoOwner,
} from '../../lib/media/videoPlayerPool';

interface StoryVideoLayerProps {
  uri: string;
  posterUri?: string | null;
  style?: any;
  contentFit?: 'cover' | 'contain' | 'fill';
  surfaceType?: 'textureView' | 'surfaceView';
  paused?: boolean;
  muted?: boolean;
  loop?: boolean;
  restartKey?: number;
  resetToStartOnMount?: boolean;
  showBufferingSpinner?: boolean;
  onDurationResolved?: (durationMs: number) => void;
  onMediaDimensions?: (width: number, height: number) => void;
  onBufferingChange?: (buffering: boolean) => void;
  onProgress?: (currentTimeSec: number, durationSec: number) => void;
  onEnded?: () => void;
}

/**
 * Dedicated expo-video layer for Story, Feed, Reels, and Listing Detail playback.
 * Uses a shared LRU player pool with disk caching, fast-start buffer options,
 * and single-surface ownership for instant Instagram-like playback & seamless Expand handoff.
 */
export const StoryVideoLayer: React.FC<StoryVideoLayerProps> = ({
  uri,
  posterUri,
  style,
  contentFit = 'cover',
  surfaceType = 'textureView',
  paused = false,
  muted = false,
  loop = false,
  restartKey = 0,
  resetToStartOnMount = false,
  showBufferingSpinner = true,
  onDurationResolved,
  onMediaDimensions,
  onBufferingChange,
  onProgress,
  onEnded,
}) => {
  const ownerId = useRef(allocateVideoOwnerId()).current;
  const latestStateRef = useRef({ paused, muted, loop });
  latestStateRef.current = { paused, muted, loop };
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const entry = useMemo(() => getOrCreatePooledEntry(uri), [uri]);
  const [, forceSurfaceRender] = useState(0);

  const [isReady, setIsReady] = useState<boolean>(
    () => entry.isReady || entry.player.status === 'readyToPlay'
  );
  const [isBuffering, setIsBuffering] = useState<boolean>(
    () => !(entry.isReady || entry.player.status === 'readyToPlay')
  );
  const [showDelayedSpinner, setShowDelayedSpinner] = useState(false);

  useEffect(() => {
    if (!isBuffering) {
      setShowDelayedSpinner(false);
      return;
    }
    const timer = setTimeout(() => {
      setShowDelayedSpinner(true);
    }, 350);
    return () => clearTimeout(timer);
  }, [isBuffering]);

  useEffect(() => {
    const readyNow = entry.isReady || entry.player.status === 'readyToPlay';
    setIsReady(readyNow);
    setIsBuffering(!readyNow);
    onBufferingChange?.(!readyNow);
    if (readyNow && entry.player.duration && entry.player.duration > 0) {
      onDurationResolved?.(Math.round(entry.player.duration * 1000));
    }
  }, [uri, entry]);

  useEffect(() => {
    const unsub = subscribePoolEntry(entry, () => {
      forceSurfaceRender((n) => n + 1);
    });
    if (resetToStartOnMount && entry.player.currentTime > 0.25) {
      try {
        entry.player.currentTime = 0;
      } catch {}
    }
    registerVideoOwner(uri, ownerId, latestStateRef.current);
    return () => {
      unsub();
      unregisterVideoOwner(uri, ownerId);
    };
  }, [uri, entry, ownerId, resetToStartOnMount]);

  useEffect(() => {
    updateVideoOwner(uri, ownerId, { paused, muted, loop });
  }, [uri, ownerId, paused, muted, loop]);

  const hasProgressListener = Boolean(onProgress);
  useEffect(() => {
    if (!hasProgressListener) return;
    try {
      entry.player.timeUpdateEventInterval = paused ? 0 : 0.1;
    } catch {}
    return () => {
      try {
        if (entry.activeSurfaceOwnerId === ownerId) {
          entry.player.timeUpdateEventInterval = 0;
        }
      } catch {}
    };
  }, [entry, ownerId, hasProgressListener, paused]);

  const lastRestartKeyRef = useRef(restartKey);
  useEffect(() => {
    if (lastRestartKeyRef.current === restartKey) return;
    lastRestartKeyRef.current = restartKey;
    try {
      entry.player.currentTime = 0;
      if (!latestStateRef.current.paused) {
        entry.player.play();
      }
    } catch {}
    const readyNow = entry.isReady || entry.player.status === 'readyToPlay';
    setIsReady(readyNow);
    setIsBuffering(!readyNow);
    onBufferingChange?.(!readyNow);
    if (readyNow && entry.player.duration && entry.player.duration > 0) {
      onDurationResolved?.(Math.round(entry.player.duration * 1000));
    }
  }, [restartKey, entry, ownerId]);

  useEventListener(entry.player, 'sourceLoad', ({ duration }) => {
    if (duration && duration > 0) {
      onDurationResolved?.(Math.round(duration * 1000));
    }
  });

  useEventListener(entry.player, 'statusChange', ({ status }) => {
    const buffering = status === 'loading';
    setIsBuffering(buffering);
    onBufferingChange?.(buffering);

    if (status === 'readyToPlay') {
      entry.isReady = true;
      setIsReady(true);
      if (entry.player.duration && entry.player.duration > 0) {
        onDurationResolved?.(Math.round(entry.player.duration * 1000));
      }
      if (!latestStateRef.current.paused && entry.activeSurfaceOwnerId === ownerId && !entry.player.playing) {
        try {
          entry.player.play();
        } catch {}
      }
    }
  });

  useEventListener(entry.player, 'timeUpdate', ({ currentTime }) => {
    if (
      onProgressRef.current &&
      entry.activeSurfaceOwnerId === ownerId &&
      !latestStateRef.current.paused
    ) {
      const dur = entry.player.duration || 0;
      if (dur > 0) {
        onProgressRef.current(currentTime, dur);
      }
    }
  });

  useEventListener(entry.player, 'playToEnd', () => {
    if (!latestStateRef.current.loop && entry.activeSurfaceOwnerId === ownerId) {
      onEndedRef.current?.();
    }
  });

  const hasSurface =
    entry.activeSurfaceOwnerId === ownerId || entry.activeSurfaceOwnerId === null;

  return (
    <View style={[style, styles.container]}>
      {hasSurface && (
        <VideoView
          player={entry.player}
          style={StyleSheet.absoluteFill}
          contentFit={contentFit}
          surfaceType={surfaceType}
          nativeControls={false}
        />
      )}

      {(!isReady || !hasSurface) && Boolean(posterUri) && (
        <Image
          source={{ uri: posterUri! }}
          style={StyleSheet.absoluteFill}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          transition={0}
          onLoad={(event) => {
            const w = event?.source?.width;
            const h = event?.source?.height;
            if (w && h) {
              onMediaDimensions?.(w, h);
            }
          }}
        />
      )}

      {showBufferingSpinner && hasSurface && showDelayedSpinner && (
        <View
          style={[
            styles.spinnerOverlay,
            posterUri ? styles.spinnerOverlayLight : null,
          ]}
          pointerEvents="none"
        >
          <ActivityIndicator size="small" color="#FFFFFF" />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  spinnerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  spinnerOverlayLight: {
    backgroundColor: 'transparent',
  },
});
