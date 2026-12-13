import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import * as Haptics from 'expo-haptics';
import { trimVideoSegment } from '../../lib/media/videoTrimmer';

const MIN_CLIP_SECONDS = 2;
const FILMSTRIP_FRAME_COUNT = 8;
const HANDLE_WIDTH = 16;

export interface VideoTrimModalProps {
  visible: boolean;
  videoUri: string | null;
  initialDurationMs?: number | null;
  maxDurationSec: number;
  modeLabel?: string;
  inline?: boolean;
  onCancel: () => void;
  onConfirm: (
    trimmedUri: string,
    metadata: { startSec: number; endSec: number; wasTrimmed: boolean }
  ) => void;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface InnerProps {
  videoUri: string;
  initialDurationMs?: number | null;
  maxDurationSec: number;
  modeLabel: string;
  onCancel: () => void;
  onConfirm: VideoTrimModalProps['onConfirm'];
}

const VideoTrimContent: React.FC<InnerProps> = ({
  videoUri,
  initialDurationMs,
  maxDurationSec,
  modeLabel,
  onCancel,
  onConfirm,
}) => {
  const insets = useSafeAreaInsets();

  const initialTotalSec = useMemo(() => {
    if (initialDurationMs && initialDurationMs > 0) {
      return Math.max(MIN_CLIP_SECONDS, initialDurationMs / 1000);
    }
    return maxDurationSec + 5;
  }, [initialDurationMs, maxDurationSec]);

  const [totalDurationSec, setTotalDurationSec] = useState<number>(initialTotalSec);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(Math.min(initialTotalSec, maxDurationSec));
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [trackWidth, setTrackWidth] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isTrimming, setIsTrimming] = useState<boolean>(false);
  const [frames, setFrames] = useState<(string | null)[]>(
    () => new Array(FILMSTRIP_FRAME_COUNT).fill(null)
  );

  // Refs for fresh PanResponder closures
  const totalDurationRef = useRef<number>(initialTotalSec);
  const startSecRef = useRef<number>(0);
  const endSecRef = useRef<number>(Math.min(initialTotalSec, maxDurationSec));
  const trackWidthRef = useRef<number>(0);
  const gestureStartBeginRef = useRef<number>(0);
  const gestureEndBeginRef = useRef<number>(0);

  totalDurationRef.current = totalDurationSec;
  startSecRef.current = startSec;
  endSecRef.current = endSec;
  trackWidthRef.current = trackWidth;

  const player = useVideoPlayer(videoUri, (p) => {
    p.loop = true;
    p.muted = false;
    p.timeUpdateEventInterval = 0.2;
    p.play();
  });

  useEffect(() => {
    try {
      player.muted = isMuted;
    } catch {}
  }, [player, isMuted]);

  useEffect(() => {
    try {
      if (isPaused || isTrimming) {
        player.pause();
      } else {
        player.play();
      }
    } catch {}
  }, [player, isPaused, isTrimming]);

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay' && player.duration && player.duration > 0) {
      const exactDur = player.duration;
      setTotalDurationSec(exactDur);
      totalDurationRef.current = exactDur;
      setStartSec((prevStart) => {
        const clampedStart = Math.max(0, Math.min(prevStart, Math.max(0, exactDur - MIN_CLIP_SECONDS)));
        const clampedEnd = Math.min(exactDur, clampedStart + maxDurationSec);
        startSecRef.current = clampedStart;
        endSecRef.current = clampedEnd;
        setEndSec(clampedEnd);
        return clampedStart;
      });
    }
  });

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    setPlayheadSec(currentTime);
    const curStart = startSecRef.current;
    const curEnd = endSecRef.current;
    if (currentTime >= curEnd - 0.1 || currentTime < curStart - 0.3) {
      try {
        player.currentTime = curStart;
      } catch {}
    }
  });

  // Extract 8 evenly spaced frames along the full video duration
  useEffect(() => {
    let cancelled = false;
    const durMs = Math.max(MIN_CLIP_SECONDS * 1000, Math.round(totalDurationSec * 1000));

    setFrames(new Array(FILMSTRIP_FRAME_COUNT).fill(null));

    (async () => {
      for (let i = 0; i < FILMSTRIP_FRAME_COUNT; i++) {
        if (cancelled) return;
        try {
          const timeMs = Math.round(((i + 0.5) / FILMSTRIP_FRAME_COUNT) * durMs);
          const thumb = await VideoThumbnails.getThumbnailAsync(videoUri, {
            time: Math.max(0, Math.min(durMs - 200, timeMs)),
            quality: 0.4,
          });
          if (!cancelled && thumb?.uri) {
            setFrames((prev) => {
              const next = [...prev];
              next[i] = thumb.uri;
              return next;
            });
          }
        } catch {
          // Skip broken frame cleanly
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videoUri, Math.round(totalDurationSec)]);

  const seekPreviewTo = (sec: number) => {
    try {
      player.currentTime = Math.max(0, sec);
      setPlayheadSec(Math.max(0, sec));
    } catch {}
  };

  // Drag entire selected window [startSec, endSec]
  const centerPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        gestureStartBeginRef.current = startSecRef.current;
        gestureEndBeginRef.current = endSecRef.current;
        try {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
      },
      onPanResponderMove: (_evt, gesture) => {
        const w = trackWidthRef.current;
        const total = totalDurationRef.current;
        if (w <= 0 || total <= 0) return;

        const windowLen = gestureEndBeginRef.current - gestureStartBeginRef.current;
        const deltaSec = (gesture.dx / w) * total;
        const maxStart = Math.max(0, total - windowLen);
        const newStart = Math.max(0, Math.min(maxStart, gestureStartBeginRef.current + deltaSec));
        const newEnd = Math.min(total, newStart + windowLen);

        startSecRef.current = newStart;
        endSecRef.current = newEnd;
        setStartSec(newStart);
        setEndSec(newEnd);
        seekPreviewTo(newStart);
      },
      onPanResponderRelease: () => {
        seekPreviewTo(startSecRef.current);
      },
    })
  ).current;

  // Drag left handle to adjust startSec
  const leftPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        gestureStartBeginRef.current = startSecRef.current;
        gestureEndBeginRef.current = endSecRef.current;
        try {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
      },
      onPanResponderMove: (_evt, gesture) => {
        const w = trackWidthRef.current;
        const total = totalDurationRef.current;
        if (w <= 0 || total <= 0) return;

        const deltaSec = (gesture.dx / w) * total;
        const minAllowedStart = Math.max(0, gestureEndBeginRef.current - maxDurationSec);
        const maxAllowedStart = Math.max(minAllowedStart, gestureEndBeginRef.current - MIN_CLIP_SECONDS);
        const newStart = Math.max(
          minAllowedStart,
          Math.min(maxAllowedStart, gestureStartBeginRef.current + deltaSec)
        );

        startSecRef.current = newStart;
        setStartSec(newStart);
        seekPreviewTo(newStart);
      },
      onPanResponderRelease: () => {
        seekPreviewTo(startSecRef.current);
      },
    })
  ).current;

  // Drag right handle to adjust endSec
  const rightPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        gestureStartBeginRef.current = startSecRef.current;
        gestureEndBeginRef.current = endSecRef.current;
        try {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
      },
      onPanResponderMove: (_evt, gesture) => {
        const w = trackWidthRef.current;
        const total = totalDurationRef.current;
        if (w <= 0 || total <= 0) return;

        const deltaSec = (gesture.dx / w) * total;
        const minAllowedEnd = Math.min(total, gestureStartBeginRef.current + MIN_CLIP_SECONDS);
        const maxAllowedEnd = Math.min(total, gestureStartBeginRef.current + maxDurationSec);
        const newEnd = Math.max(
          minAllowedEnd,
          Math.min(maxAllowedEnd, gestureEndBeginRef.current + deltaSec)
        );

        endSecRef.current = newEnd;
        setEndSec(newEnd);
      },
      onPanResponderRelease: () => {
        seekPreviewTo(Math.max(startSecRef.current, endSecRef.current - 1.5));
      },
    })
  ).current;

  const handleConfirmTrim = async () => {
    if (isTrimming) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}

    setIsTrimming(true);
    try {
      const result = await trimVideoSegment(videoUri, startSec * 1000, endSec * 1000);
      if (!result.trimmed) {
        setIsTrimming(false);
        Alert.alert(
          'Native Trim Preview',
          'In Expo Go, native video cutting is bypassed. Build the preview APK to trim clips on-device.',
          [
            {
              text: 'Continue Anyway',
              onPress: () =>
                onConfirm(result.uri, {
                  startSec,
                  endSec,
                  wasTrimmed: false,
                }),
            },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
        return;
      }

      onConfirm(result.uri, {
        startSec,
        endSec,
        wasTrimmed: true,
      });
    } catch (err: any) {
      Alert.alert('Trim Failed', err?.message || 'Could not trim video segment.');
      setIsTrimming(false);
    }
  };

  const safeTotal = Math.max(1, totalDurationSec);
  const leftPx = trackWidth > 0 ? (startSec / safeTotal) * trackWidth : 0;
  const rightPx = trackWidth > 0 ? (endSec / safeTotal) * trackWidth : trackWidth;
  const windowWidthPx = Math.max(HANDLE_WIDTH * 2 + 12, rightPx - leftPx);
  const clampedPlayheadSec = Math.max(startSec, Math.min(endSec, playheadSec));
  const playheadLeftPx =
    trackWidth > 0 ? (clampedPlayheadSec / safeTotal) * trackWidth : leftPx;
  const selectedDurationSec = Math.max(1, Math.round(endSec - startSec));

  return (
    <View style={styles.root}>
      {/* TOP BAR */}
      <View
        style={[
          styles.topBar,
          { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 20 : 48) },
        ]}
      >
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={onCancel}
          disabled={isTrimming}
          activeOpacity={0.8}
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.topCenter}>
          <Text style={styles.topTitle}>Trim {modeLabel} Video</Text>
          <Text style={styles.topSub}>Max {maxDurationSec}s allowed</Text>
        </View>

        <TouchableOpacity
          style={[styles.doneBtn, isTrimming && { opacity: 0.7 }]}
          onPress={handleConfirmTrim}
          disabled={isTrimming}
          activeOpacity={0.85}
        >
          {isTrimming ? (
            <ActivityIndicator size="small" color="#0F172A" />
          ) : (
            <Text style={styles.doneBtnText}>Done</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* CENTER VIDEO PREVIEW */}
      <View style={styles.previewWrap}>
        <Pressable
          style={styles.previewPressable}
          onPress={() => setIsPaused((p) => !p)}
          disabled={isTrimming}
        >
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={false}
          />
          {isPaused && !isTrimming && (
            <View style={styles.centerPlayOverlay} pointerEvents="none">
              <View style={styles.centerPlayCircle}>
                <Ionicons name="play" size={28} color="#FFFFFF" style={{ marginLeft: 3 }} />
              </View>
            </View>
          )}
        </Pressable>

        <TouchableOpacity
          style={styles.speakerBtn}
          onPress={() => setIsMuted((m) => !m)}
          activeOpacity={0.8}
        >
          <Ionicons
            name={isMuted ? 'volume-mute' : 'volume-high'}
            size={18}
            color="#FFFFFF"
          />
        </TouchableOpacity>
      </View>

      {/* BOTTOM FILMSTRIP TIMELINE & HANDLES */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 22) }]}>
        <View style={styles.timeMetaRow}>
          <Text style={styles.timeLabel}>{formatSeconds(startSec)}</Text>
          <View style={styles.selectedPill}>
            <Text style={styles.selectedPillText}>
              {formatSeconds(startSec)} – {formatSeconds(endSec)} · {selectedDurationSec}s
            </Text>
          </View>
          <Text style={styles.timeLabel}>{formatSeconds(endSec)}</Text>
        </View>

        <View
          style={styles.timelineTrack}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
        >
          {/* 8 Filmstrip Thumbnail Tiles */}
          <View style={styles.filmstripRow}>
            {frames.map((uri, idx) =>
              uri ? (
                <Image
                  key={idx}
                  source={{ uri }}
                  style={styles.filmstripTile}
                  contentFit="cover"
                />
              ) : (
                <View key={idx} style={styles.filmstripPlaceholder} />
              )
            )}
          </View>

          {trackWidth > 0 && (
            <>
              {/* Left Dimmed Overlay */}
              {leftPx > 0 && (
                <View
                  style={[styles.dimOverlay, { left: 0, width: leftPx }]}
                  pointerEvents="none"
                />
              )}

              {/* Right Dimmed Overlay */}
              {rightPx < trackWidth && (
                <View
                  style={[
                    styles.dimOverlay,
                    { left: rightPx, width: Math.max(0, trackWidth - rightPx) },
                  ]}
                  pointerEvents="none"
                />
              )}

              {/* Live Playhead Indicator */}
              <View
                style={[styles.playheadNeedle, { left: playheadLeftPx }]}
                pointerEvents="none"
              />

              {/* Active Trim Frame (Left Handle + Center Window + Right Handle) */}
              <View
                style={[
                  styles.trimWindow,
                  {
                    left: leftPx,
                    width: windowWidthPx,
                  },
                ]}
              >
                <View style={styles.trimTopBottomBorder} pointerEvents="none" />

                {/* Left Handle */}
                <View style={[styles.trimHandle, styles.trimHandleLeft]} {...leftPanResponder.panHandlers}>
                  <Ionicons name="chevron-back" size={14} color="#0F172A" />
                </View>

                {/* Draggable Center Region */}
                <View style={styles.trimCenterDragArea} {...centerPanResponder.panHandlers} />

                {/* Right Handle */}
                <View style={[styles.trimHandle, styles.trimHandleRight]} {...rightPanResponder.panHandlers}>
                  <Ionicons name="chevron-forward" size={14} color="#0F172A" />
                </View>
              </View>
            </>
          )}
        </View>

        <Text style={styles.hintText}>
          Drag the window to pick the best {maxDurationSec}s of your video
        </Text>
      </View>

      {/* Cutting Progress Overlay */}
      {isTrimming && (
        <View style={styles.trimmingOverlay}>
          <View style={styles.trimmingCard}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.trimmingTitle}>Trimming clip...</Text>
            <Text style={styles.trimmingSub}>
              Cutting {selectedDurationSec}s on-device for fast upload
            </Text>
          </View>
        </View>
      )}
    </View>
  );
};

export const VideoTrimModal: React.FC<VideoTrimModalProps> = ({
  visible,
  videoUri,
  initialDurationMs,
  maxDurationSec,
  modeLabel = 'Video',
  inline = false,
  onCancel,
  onConfirm,
}) => {
  if (!visible || !videoUri) return null;

  const body = (
    <VideoTrimContent
      key={videoUri}
      videoUri={videoUri}
      initialDurationMs={initialDurationMs}
      maxDurationSec={maxDurationSec}
      modeLabel={modeLabel}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );

  if (inline) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          backgroundColor: '#000000',
          zIndex: 420,
        }}
      >
        {body}
      </View>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onCancel}>
      {body}
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#000000',
    zIndex: 10,
  },
  cancelBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    alignItems: 'center',
  },
  topTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  topSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 1,
  },
  doneBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  previewWrap: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#000000',
    marginHorizontal: 12,
    borderRadius: 16,
    overflow: 'hidden',
  },
  previewPressable: {
    flex: 1,
  },
  centerPlayOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPlayCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  speakerBtn: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 14,
    backgroundColor: '#000000',
  },
  timeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  timeLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#CBD5E1',
    minWidth: 38,
  },
  selectedPill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  selectedPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  timelineTrack: {
    height: 58,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#1E293B',
  },
  filmstripRow: {
    flex: 1,
    flexDirection: 'row',
  },
  filmstripTile: {
    flex: 1,
    height: '100%',
  },
  filmstripPlaceholder: {
    flex: 1,
    height: '100%',
    backgroundColor: '#1E293B',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: 'rgba(255,255,255,0.08)',
  },
  dimOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
  },
  playheadNeedle: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    width: 2.5,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    zIndex: 12,
  },
  trimWindow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    zIndex: 10,
  },
  trimTopBottomBorder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopWidth: 3,
    borderBottomWidth: 3,
    borderColor: '#FFFFFF',
  },
  trimHandle: {
    width: HANDLE_WIDTH,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 14,
  },
  trimHandleLeft: {
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  trimHandleRight: {
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
  },
  trimCenterDragArea: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  hintText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 12,
  },
  trimmingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  trimmingCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    paddingVertical: 24,
    paddingHorizontal: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  trimmingTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 12,
  },
  trimmingSub: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
    textAlign: 'center',
  },
});
