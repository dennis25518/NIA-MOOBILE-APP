import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { MusicTrack } from '../../lib/media/musicService';
import { StoryVideoLayer } from '../feed/StoryVideoLayer';
import { MusicPickerModal } from '../feed/MusicPickerModal';
import { StoryMusicPill } from '../feed/StoryMusicPill';
import { VideoTrimModal } from '../common/VideoTrimModal';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface MediaSlide {
  id: string;
  type: 'video' | 'photo';
  uri: string;
  photoIndex?: number;
}

interface MediaPreviewScreenProps {
  visible: boolean;
  selectedPhotos: string[];
  setSelectedPhotos: React.Dispatch<React.SetStateAction<string[]>>;
  selectedVideoUri?: string | null;
  setSelectedVideoUri?: React.Dispatch<React.SetStateAction<string | null>>;
  selectedMusicTrack: MusicTrack | null;
  onSelectMusicTrack: (track: MusicTrack | null) => void;
  allowAddPhotos?: boolean;
  maxVideoDurationSec?: number;
  trimModeLabel?: string;
  onBack: () => void;
  onAddMoreMedia: () => void;
  onNext: () => void;
}

export const MediaPreviewScreen: React.FC<MediaPreviewScreenProps> = ({
  visible,
  selectedPhotos,
  setSelectedPhotos,
  selectedVideoUri,
  setSelectedVideoUri,
  selectedMusicTrack,
  onSelectMusicTrack,
  allowAddPhotos = true,
  maxVideoDurationSec = 60,
  trimModeLabel = 'Product Video',
  onBack,
  onAddMoreMedia,
  onNext,
}) => {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const { play: playAudio, stop: stopAudio } = useAudioPlayer();

  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [showTrimModal, setShowTrimModal] = useState(false);
  const [videoSyncKey, setVideoSyncKey] = useState(0);

  const slides: MediaSlide[] = useMemo(() => {
    const items: MediaSlide[] = [];
    if (selectedVideoUri) {
      items.push({ id: `video-${selectedVideoUri}`, type: 'video', uri: selectedVideoUri });
    }
    selectedPhotos.forEach((uri, idx) => {
      items.push({ id: `photo-${idx}-${uri}`, type: 'photo', uri, photoIndex: idx });
    });
    return items;
  }, [selectedVideoUri, selectedPhotos]);

  useEffect(() => {
    if (activeIndex >= slides.length && slides.length > 0) {
      const clamped = slides.length - 1;
      setActiveIndex(clamped);
      scrollRef.current?.scrollTo({ x: clamped * SCREEN_WIDTH, animated: false });
    } else if (slides.length === 0) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  useEffect(() => {
    if (visible) {
      setActiveIndex(0);
      setIsMuted(false);
      scrollRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [visible]);

  // Sync selected music track playback with preview stage (and replace video's own audio)
  useEffect(() => {
    const shouldPlaySong =
      visible &&
      !showMusicPicker &&
      !showTrimModal &&
      !isMuted &&
      Boolean(selectedMusicTrack?.previewUrl);

    if (shouldPlaySong && selectedMusicTrack?.previewUrl) {
      const startMs = Math.max(0, Math.round((selectedMusicTrack.startTimeSec || 0) * 1000));
      void playAudio(
        selectedMusicTrack.previewUrl,
        `post_preview_${selectedMusicTrack.id}`,
        true,
        startMs
      );
      if (selectedVideoUri) {
        setVideoSyncKey((k) => k + 1);
      }
      return () => {
        void stopAudio();
      };
    }

    void stopAudio();
  }, [
    visible,
    showMusicPicker,
    showTrimModal,
    isMuted,
    selectedMusicTrack?.id,
    selectedMusicTrack?.previewUrl,
    selectedMusicTrack?.startTimeSec,
    selectedVideoUri,
    playAudio,
    stopAudio,
  ]);

  if (!visible) return null;

  const hasMedia = slides.length > 0;
  const canAddMore = allowAddPhotos && selectedPhotos.length < 10;
  const hasReplacementMusic = Boolean(selectedMusicTrack?.previewUrl);

  const handleJumpToSlide = (index: number) => {
    Haptics.selectionAsync().catch(() => {});
    setActiveIndex(index);
    scrollRef.current?.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
  };

  const handleRemoveSlide = (slide: MediaSlide) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (slide.type === 'video') {
      setSelectedVideoUri?.(null);
      return;
    }
    if (typeof slide.photoIndex === 'number') {
      setSelectedPhotos((prev) => prev.filter((_, idx) => idx !== slide.photoIndex));
    }
  };

  const heroImageUri = selectedPhotos[0] || selectedVideoUri || undefined;

  return (
    <View style={styles.container}>
      {/* Top Bar */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
        <TouchableOpacity
          style={styles.iconCircleBtn}
          onPress={() => {
            void stopAudio();
            onBack();
          }}
          activeOpacity={0.75}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>

        {selectedMusicTrack ? (
          <StoryMusicPill
            track={selectedMusicTrack}
            maxWidth={Math.min(208, SCREEN_WIDTH - 148)}
            containerStyle={styles.darkMusicPill}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setShowMusicPicker(true);
            }}
            onRemove={() => {
              Haptics.selectionAsync().catch(() => {});
              onSelectMusicTrack(null);
            }}
          />
        ) : (
          <TouchableOpacity
            style={styles.audioPill}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setShowMusicPicker(true);
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="musical-notes" size={15} color="#FFFFFF" />
            <Text style={styles.audioPillText} numberOfLines={1}>
              Add audio
            </Text>
          </TouchableOpacity>
        )}

        {selectedVideoUri ? (
          <TouchableOpacity
            style={styles.trimPillBtn}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setShowTrimModal(true);
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="cut-outline" size={15} color="#FFFFFF" />
            <Text style={styles.trimPillText}>Trim</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.topRightSpacer} />
        )}
      </View>

      {/* Main Media Verification Stage */}
      <View style={styles.stageContainer}>
        {hasMedia ? (
          <>
            <ScrollView
              ref={scrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              bounces={false}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                if (idx >= 0 && idx < slides.length) {
                  setActiveIndex(idx);
                }
              }}
              style={styles.pager}
            >
              {slides.map((slide, idx) => (
                <View key={slide.id} style={styles.slideFrame}>
                  {slide.type === 'video' ? (
                    <TouchableOpacity
                      style={styles.mediaCard}
                      activeOpacity={0.95}
                      onPress={() => setIsMuted((m) => !m)}
                    >
                      <StoryVideoLayer
                        uri={slide.uri}
                        style={styles.mediaContent}
                        contentFit="contain"
                        paused={
                          !visible ||
                          activeIndex !== idx ||
                          showMusicPicker ||
                          showTrimModal
                        }
                        muted={hasReplacementMusic || isMuted}
                        loop
                        restartKey={videoSyncKey}
                      />
                      <View style={styles.muteBadge}>
                        <Ionicons
                          name={isMuted ? 'volume-mute' : 'volume-high'}
                          size={15}
                          color="#FFFFFF"
                        />
                      </View>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.mediaCard}>
                      <Image
                        source={{ uri: slide.uri }}
                        style={styles.mediaContent}
                        contentFit="contain"
                        transition={150}
                      />
                    </View>
                  )}
                </View>
              ))}
            </ScrollView>

            {slides.length > 1 && (
              <View style={styles.counterBadge}>
                <Text style={styles.counterBadgeText}>
                  {activeIndex + 1}/{slides.length}
                </Text>
              </View>
            )}
          </>
        ) : (
          <View style={styles.emptyStage}>
            <Ionicons name="images-outline" size={44} color="#52525B" />
            <Text style={styles.emptyTitle}>No media selected</Text>
            <Text style={styles.emptySub}>Tap + below or go back to pick photos or video</Text>
            <TouchableOpacity style={styles.emptyPickBtn} onPress={onAddMoreMedia}>
              <Text style={styles.emptyPickBtnText}>Choose Media</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Bottom Thumbnail Strip & Next Button */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) + 6 }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.thumbStrip}
          style={styles.thumbScroll}
        >
          {slides.map((slide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <TouchableOpacity
                key={slide.id}
                style={[styles.thumbWrap, isActive && styles.thumbWrapActive]}
                onPress={() => handleJumpToSlide(idx)}
                activeOpacity={0.85}
              >
                <Image
                  source={{ uri: slide.uri }}
                  style={styles.thumbImage}
                  contentFit="cover"
                />
                {slide.type === 'video' && (
                  <View style={styles.thumbVideoBadge}>
                    <Ionicons name="play" size={10} color="#FFFFFF" />
                  </View>
                )}
                <TouchableOpacity
                  style={styles.thumbRemoveBtn}
                  onPress={() => handleRemoveSlide(slide)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name="close" size={11} color="#FFFFFF" />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          })}

          {canAddMore && (
            <TouchableOpacity
              style={styles.addMoreThumbBtn}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                void stopAudio();
                onAddMoreMedia();
              }}
              activeOpacity={0.8}
            >
              <Ionicons name="add" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          )}
        </ScrollView>

        <TouchableOpacity
          style={[styles.nextBtn, !hasMedia && styles.nextBtnDisabled]}
          onPress={() => {
            if (!hasMedia) return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            void stopAudio();
            onNext();
          }}
          disabled={!hasMedia}
          activeOpacity={0.85}
        >
          <Text style={styles.nextBtnText}>Next</Text>
          <Ionicons name="arrow-forward" size={16} color="#09090B" />
        </TouchableOpacity>
      </View>

      {/* Music Picker */}
      <MusicPickerModal
        visible={showMusicPicker}
        onClose={() => setShowMusicPicker(false)}
        selectedTrack={selectedMusicTrack}
        onSelectTrack={(track) => {
          onSelectMusicTrack(track);
          setShowMusicPicker(false);
        }}
        heroImageUri={heroImageUri}
      />

      {/* Video Trimmer (only mounted when active for video) */}
      {selectedVideoUri && (
        <VideoTrimModal
          inline
          visible={showTrimModal}
          videoUri={selectedVideoUri}
          maxDurationSec={maxVideoDurationSec}
          modeLabel={trimModeLabel}
          onCancel={() => setShowTrimModal(false)}
          onConfirm={(trimmedUri) => {
            setSelectedVideoUri?.(trimmedUri);
            setShowTrimModal(false);
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0B',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  iconCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRightSpacer: {
    width: 40,
    height: 40,
  },
  audioPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: SCREEN_WIDTH * 0.56,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  audioPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  darkMusicPill: {
    backgroundColor: '#27272A',
    borderColor: 'rgba(255,255,255,0.16)',
  },
  trimPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  trimPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  stageContainer: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  pager: {
    flex: 1,
  },
  slideFrame: {
    width: SCREEN_WIDTH,
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaCard: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#141417',
  },
  mediaContent: {
    width: '100%',
    height: '100%',
  },
  muteBadge: {
    position: 'absolute',
    bottom: 14,
    right: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterBadge: {
    position: 'absolute',
    top: 16,
    right: 22,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  counterBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
  },
  emptySub: {
    color: '#A1A1AA',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
  },
  emptyPickBtn: {
    marginTop: 16,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  emptyPickBtnText: {
    color: '#09090B',
    fontSize: 13,
    fontWeight: '700',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 10,
    backgroundColor: '#0A0A0B',
  },
  thumbScroll: {
    flex: 1,
  },
  thumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  thumbWrap: {
    width: 52,
    height: 52,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
    position: 'relative',
  },
  thumbWrapActive: {
    borderColor: '#FFFFFF',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbVideoBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMoreThumbBtn: {
    width: 52,
    height: 52,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 24,
  },
  nextBtnDisabled: {
    opacity: 0.4,
  },
  nextBtnText: {
    color: '#09090B',
    fontSize: 14,
    fontWeight: '700',
  },
});
