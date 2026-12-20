import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Platform,
  Dimensions,
  PanResponder,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {
  MusicTrack,
  searchGlobalMusic,
  getTracksForTab,
  MUSIC_GLOBAL_TABS,
  CURATED_GLOBAL_TRACKS,
} from '../../lib/media/musicService';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const CLIP_DURATION_OPTIONS = [5, 10, 15, 30] as const;

const formatClipClock = (totalSec: number): string => {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? `0${secs}` : secs}`;
};
const WAVEFORM_BARS = [
  14, 22, 32, 18, 26, 38, 28, 16, 24, 34, 20, 28, 42, 24, 18, 30, 38, 26,
  20, 36, 44, 28, 22, 34, 26, 18, 28, 38, 24, 18, 32, 26, 20, 36, 28, 16,
];

interface MusicPickerModalProps {
  visible: boolean;
  onClose: () => void;
  selectedTrack: MusicTrack | null;
  onSelectTrack: (track: MusicTrack | null) => void;
  heroImageUri?: string | null;
}

export const MusicPickerModal: React.FC<MusicPickerModalProps> = ({
  visible,
  onClose,
  selectedTrack,
  onSelectTrack,
  heroImageUri,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const {
    trackId: playingTrackId,
    isPlaying,
    isLoading: isAudioLoading,
    positionMillis,
    durationMillis,
    play,
    pause,
    resume,
    stop,
    seekTo,
  } = useAudioPlayer();

  // Mode: 'search' (discovery list) or 'trim' (Instagram-style scrubber screen)
  const [step, setStep] = useState<'search' | 'trim'>('search');
  const [activeTrimTrack, setActiveTrimTrack] = useState<MusicTrack | null>(null);

  // Active audition track in Screen 1 (powers the floating mini-player)
  const [activeAuditionTrack, setActiveAuditionTrack] = useState<MusicTrack | null>(null);

  // Trimmer settings
  const [startTimeSec, setStartTimeSec] = useState<number>(0);
  const [clipDurationSec, setClipDurationSec] = useState<number>(15); // 15 or 30 sec
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Search settings
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTab, setSelectedTab] = useState(MUSIC_GLOBAL_TABS[0].id);
  const [tracks, setTracks] = useState<MusicTrack[]>(() => getTracksForTab(MUSIC_GLOBAL_TABS[0].id));
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const searchTimeoutRef = useRef<any>(null);

  // Clear loading state once audio starts playing
  useEffect(() => {
    if (isPlaying) {
      setLoadingTrackId(null);
    }
  }, [isPlaying]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  // Perform search
  const executeSearch = useCallback(async (term: string) => {
    setIsSearching(true);
    try {
      const results = await searchGlobalMusic(term);
      setTracks(results.length > 0 ? results : getTracksForTab(selectedTab));
    } catch {
      setTracks(getTracksForTab(selectedTab));
    } finally {
      setIsSearching(false);
    }
  }, [selectedTab]);

  // Debounced search on input change
  const handleQueryChange = (text: string) => {
    setSearchQuery(text);
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    if (!text.trim()) {
      setTracks(getTracksForTab(selectedTab));
      return;
    }
    searchTimeoutRef.current = setTimeout(() => {
      executeSearch(text);
    }, 300);
  };

  // Tab switch - immediate instant loading from 170+ song catalog
  const handleSelectTab = (tabId: string) => {
    triggerHaptic();
    setSelectedTab(tabId);
    setSearchQuery('');
    const tabTracks = getTracksForTab(tabId);
    setTracks(tabTracks);
  };

  // Reset state on open/close
  useEffect(() => {
    if (visible) {
      if (selectedTrack) {
        setActiveTrimTrack(selectedTrack);
        setActiveAuditionTrack(selectedTrack);
        setStartTimeSec(selectedTrack.startTimeSec || 0);
        setClipDurationSec(selectedTrack.clipDurationSec || 15);
        setStep('trim');
        play(
          selectedTrack.previewUrl,
          `trim_${selectedTrack.id}`,
          true,
          (selectedTrack.startTimeSec || 0) * 1000
        );
      } else {
        setStep('search');
        setActiveAuditionTrack(null);
        setSelectedTab(MUSIC_GLOBAL_TABS[0].id);
        setSearchQuery('');
        setTracks(getTracksForTab(MUSIC_GLOBAL_TABS[0].id));
      }
    } else {
      stop();
      setLoadingTrackId(null);
    }
  }, [visible]);

  // Clean up audio on close
  const handleClose = () => {
    triggerHaptic();
    stop();
    setLoadingTrackId(null);
    onClose();
  };

  // Tapping a song row in Screen 1: Auditions track and shows loading spinner over artwork
  const handleSelectSongRow = (item: MusicTrack) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setActiveAuditionTrack(item);

    if (playingTrackId === `list_${item.id}` && isPlaying) {
      pause();
    } else {
      setLoadingTrackId(item.id);
      play(item.previewUrl, `list_${item.id}`, true, 0);
    }
  };

  // Proceed from floating mini-player to Screen 2 (Trimmer) via Arrow button
  const handleProceedToTrimmer = (item: MusicTrack) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setActiveTrimTrack(item);
    setStartTimeSec(item.startTimeSec || 0);
    setClipDurationSec(item.clipDurationSec || 15);
    setStep('trim');
    play(item.previewUrl, `trim_${item.id}`, true, (item.startTimeSec || 0) * 1000);
  };

  // Toggle mini-player play/pause
  const handleToggleMiniPlayerPlay = () => {
    triggerHaptic();
    if (!activeAuditionTrack) return;
    if (isPlaying) {
      pause();
    } else {
      if (playingTrackId === `list_${activeAuditionTrack.id}`) {
        resume();
      } else {
        play(activeAuditionTrack.previewUrl, `list_${activeAuditionTrack.id}`, true, 0);
      }
    }
  };

  // Confirm trimmed music (Done button)
  const handleConfirmTrim = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    stop();
    if (activeTrimTrack) {
      onSelectTrack({
        ...activeTrimTrack,
        startTimeSec,
        clipDurationSec,
      });
    }
    onClose();
  };

  // Remove music (Trash button)
  const handleRemoveTrack = () => {
    triggerHaptic();
    stop();
    onSelectTrack(null);
    onClose();
  };

  // Toggle 5s / 10s / 15s / 30s clip length
  const previewDurationSec =
    step === 'trim' && durationMillis >= 5000
      ? Math.max(15, Math.round(durationMillis / 1000))
      : 30;
  const maxStartSec = Math.max(0, previewDurationSec - clipDurationSec);

  const startTimeSecRef = useRef(startTimeSec);
  startTimeSecRef.current = startTimeSec;
  const maxStartSecRef = useRef(maxStartSec);
  maxStartSecRef.current = maxStartSec;
  const clipDurationSecRef = useRef(clipDurationSec);
  clipDurationSecRef.current = clipDurationSec;
  const previewDurationSecRef = useRef(previewDurationSec);
  previewDurationSecRef.current = previewDurationSec;
  const dragOriginStartSecRef = useRef(0);
  const grantLocationXRef = useRef(0);
  const scrubberWidthRef = useRef(SCREEN_WIDTH - 40);
  const lastTrimLoopSeekAtRef = useRef(0);

  const handleToggleDuration = () => {
    triggerHaptic();
    const available = CLIP_DURATION_OPTIONS.filter((d) => d <= previewDurationSec);
    const list = available.length > 0 ? available : [15];
    const currentIdx = list.indexOf(clipDurationSec as any);
    const nextDuration = list[(currentIdx + 1) % list.length];
    const nextMaxStart = Math.max(0, previewDurationSec - nextDuration);
    const clampedStart = Math.min(startTimeSec, nextMaxStart);

    setClipDurationSec(nextDuration);
    if (clampedStart !== startTimeSec) {
      setStartTimeSec(clampedStart);
      startTimeSecRef.current = clampedStart;
      void seekTo(clampedStart * 1000);
    }
  };

  // Loop audio inside the selected [startTimeSec .. startTimeSec + clipDurationSec] window
  useEffect(() => {
    if (!visible || step !== 'trim' || !isPlaying || isDragging) return;
    const endMs = (startTimeSec + clipDurationSec) * 1000;
    if (positionMillis >= endMs) {
      const now = Date.now();
      if (now - lastTrimLoopSeekAtRef.current > 600) {
        lastTrimLoopSeekAtRef.current = now;
        void seekTo(startTimeSec * 1000);
      }
    }
  }, [
    visible,
    step,
    isPlaying,
    isDragging,
    positionMillis,
    startTimeSec,
    clipDurationSec,
    seekTo,
  ]);

  // Toggle play/pause on trimmer screen
  const handleTogglePlayTrim = () => {
    triggerHaptic();
    if (!activeTrimTrack) return;
    if (isPlaying) {
      pause();
    } else {
      play(activeTrimTrack.previewUrl, `trim_${activeTrimTrack.id}`, true, startTimeSec * 1000);
    }
  };

  // Scrubber Pan Responder reading live refs so drag never resets to stale 0
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        dragOriginStartSecRef.current = startTimeSecRef.current;
        grantLocationXRef.current = evt.nativeEvent.locationX ?? 0;
        setIsDragging(true);
        triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
      },
      onPanResponderMove: (_, gestureState) => {
        if (maxStartSecRef.current <= 0) return;
        const width = Math.max(1, scrubberWidthRef.current);
        const deltaSec = (gestureState.dx / width) * previewDurationSecRef.current;
        const nextSec = Math.max(
          0,
          Math.min(
            maxStartSecRef.current,
            Math.round(dragOriginStartSecRef.current + deltaSec)
          )
        );
        if (nextSec !== startTimeSecRef.current) {
          startTimeSecRef.current = nextSec;
          setStartTimeSec(nextSec);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        setIsDragging(false);
        const width = Math.max(1, scrubberWidthRef.current);
        let finalSec = startTimeSecRef.current;
        if (Math.abs(gestureState.dx) < 4 && maxStartSecRef.current > 0) {
          const tapRatio = Math.max(0, Math.min(1, grantLocationXRef.current / width));
          const centeredStart =
            tapRatio * previewDurationSecRef.current - clipDurationSecRef.current / 2;
          finalSec = Math.max(
            0,
            Math.min(maxStartSecRef.current, Math.round(centeredStart))
          );
          startTimeSecRef.current = finalSec;
          setStartTimeSec(finalSec);
        }
        void seekTo(finalSec * 1000);
        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      },
      onPanResponderTerminate: () => {
        setIsDragging(false);
      },
    })
  ).current;

  // ============================================================
  // SCREEN 1: DISCOVERY SHEET (MATCHING INSTAGRAM SCREENSHOT)
  // ============================================================
  const renderSearchScreen = () => {
    const isMiniPlayerPlaying = Boolean(
      activeAuditionTrack &&
      playingTrackId === `list_${activeAuditionTrack.id}` &&
      isPlaying
    );

    return (
      <View style={[styles.container, { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 12 : 8) }]}>
        <StatusBar style={colors.statusBar} />
        {/* Minimalist Top Drag Handle */}
        <View style={styles.sheetHandleWrap}>
          <View style={styles.sheetHandle} />
        </View>

        {/* TOP SEARCH BAR WITH CLEAN CLOSE BUTTON */}
        <View style={styles.topSearchRow}>
          <View style={styles.searchBarBox}>
            <Ionicons name="search" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={handleQueryChange}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
            {isSearching && <ActivityIndicator size="small" color={colors.textPrimary} style={{ marginLeft: 6 }} />}
          </View>

          <TouchableOpacity
            style={styles.topCloseBtn}
            onPress={handleClose}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.7}
          >
            <Ionicons name="close" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        {/* UNIVERSAL INSTAGRAM FILTER TABS (5 Tabs with smooth horizontal scroll) */}
        <View style={styles.tabBarWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabBarScrollContainer}
          >
            {MUSIC_GLOBAL_TABS.map((tab) => {
              const isTabActive = selectedTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.tabPill, isTabActive && styles.tabPillActive]}
                  onPress={() => handleSelectTab(tab.id)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.tabPillText, isTabActive && styles.tabPillTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* TRACK LIST */}
        <FlatList
          data={tracks.filter((t): t is MusicTrack => Boolean(t?.id))}
          keyExtractor={(item, index) => item?.id || `track-${index}`}
          renderItem={({ item }) => {
            const isThisAuditioning = Boolean(
              activeAuditionTrack?.id === item.id &&
              playingTrackId === `list_${item.id}` &&
              isPlaying
            );

            const isThisLoading = Boolean(
              activeAuditionTrack?.id === item.id &&
              (loadingTrackId === item.id || (isAudioLoading && playingTrackId === `list_${item.id}`))
            );

            return (
              <TouchableOpacity
                style={styles.trackRow}
                onPress={() => handleSelectSongRow(item)}
                activeOpacity={0.7}
              >
                {/* Album Artwork with loading spinner while buffering & animated equalizer when playing */}
                <View style={styles.artworkWrap}>
                  <Image
                    source={{ uri: item.artwork }}
                    style={styles.artworkImg}
                    contentFit="cover"
                    transition={150}
                  />
                  {isThisLoading ? (
                    <View style={styles.artworkPlayingOverlay}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    </View>
                  ) : isThisAuditioning ? (
                    <View style={styles.artworkPlayingOverlay}>
                      <Ionicons name="volume-high" size={16} color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>

                {/* Track Details with Blue highlight and Equalizer Bars when active */}
                <View style={styles.trackInfo}>
                  <View style={styles.trackTitleRow}>
                    {isThisAuditioning && (
                      <Text style={styles.animatedEqualizerText}>ııı </Text>
                    )}
                    <Text
                      style={[styles.trackTitle, isThisAuditioning && styles.trackTitleActive]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                  </View>
                  <Text style={styles.trackArtist} numberOfLines={1}>
                    {item.artist} {item.genre ? `• ${item.genre}` : ''}
                  </Text>
                </View>

                {/* Bookmark ribbon icon matching Instagram */}
                <TouchableOpacity
                  style={styles.bookmarkBtn}
                  onPress={() => triggerHaptic()}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="bookmark-outline" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: activeAuditionTrack ? 120 + insets.bottom : 40 + insets.bottom },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
        />

        {/* FLOATING BOTTOM MINI-PLAYER (MATCHING INSTAGRAM SCREENSHOT) */}
        {activeAuditionTrack && (
          <View style={[styles.miniPlayerWrap, { bottom: Math.max(insets.bottom, 16) + 8 }]}>
            <TouchableOpacity
              style={styles.miniPlayerBar}
              onPress={handleToggleMiniPlayerPlay}
              activeOpacity={0.9}
            >
              {/* Left: Thumbnail Artwork */}
              <Image
                source={{ uri: activeAuditionTrack.artwork }}
                style={styles.miniPlayerThumb}
                contentFit="cover"
              />

              {/* Middle: Title & Artist */}
              <View style={styles.miniPlayerInfo}>
                <Text style={styles.miniPlayerTitle} numberOfLines={1}>
                  {activeAuditionTrack.title}
                </Text>
                <Text style={styles.miniPlayerArtist} numberOfLines={1}>
                  {activeAuditionTrack.artist}
                </Text>
              </View>

              {/* Right: Thick Pause Button */}
              <TouchableOpacity
                style={styles.miniPlayerPauseBtn}
                onPress={handleToggleMiniPlayerPlay}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name={isMiniPlayerPlaying ? 'pause' : 'play'}
                  size={24}
                  color="#FFFFFF"
                />
              </TouchableOpacity>

              {/* Far Right: Circular Next Arrow Button (➔ Proceed to Trimmer) */}
              <TouchableOpacity
                style={styles.miniPlayerNextBtn}
                onPress={() => handleProceedToTrimmer(activeAuditionTrack)}
                activeOpacity={0.85}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="arrow-forward" size={18} color="#000000" />
              </TouchableOpacity>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // ============================================================
  // SCREEN 2: TRUE INSTAGRAM AUDIO TRIMMER (NIA LIGHT THEME)
  // ============================================================
  const renderTrimmerScreen = () => {
    if (!activeTrimTrack) return null;

    const windowWidthPercent = Math.min(
      100,
      (clipDurationSec / Math.max(1, previewDurationSec)) * 100
    );
    const leftPercent =
      maxStartSec > 0 ? (startTimeSec / maxStartSec) * (100 - windowWidthPercent) : 0;
    const progressPct = Math.max(
      0,
      Math.min(
        100,
        ((positionMillis / 1000 - startTimeSec) / Math.max(1, clipDurationSec)) * 100
      )
    );

    return (
      <View style={styles.trimmerContainer}>
        {/* Dimmed Background Photo Preview */}
        {heroImageUri ? (
          <Image
            source={{ uri: heroImageUri }}
            style={styles.trimmerHeroBackground}
            contentFit="cover"
          />
        ) : (
          <View style={styles.trimmerHeroFallback} />
        )}
        <View style={styles.trimmerHeroDimmer} />

        {/* Top Dismiss Button */}
        <TouchableOpacity
          style={[styles.trimmerCloseTopBtn, { top: Math.max(insets.top, 20) }]}
          onPress={handleClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Clean Nia White Bottom Sheet */}
        <View style={[styles.trimmerSheetLight, { paddingBottom: Math.max(insets.bottom, 20) + 12 }]}>
          {/* Sheet Handle */}
          <View style={styles.trimmerSheetHandle} />

          {/* Top Bar: Trash on Left | Done on Right */}
          <View style={styles.trimmerTopBar}>
            <TouchableOpacity
              onPress={handleRemoveTrack}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.trimmerTrashBtn}
            >
              <Ionicons name="trash-outline" size={22} color={colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleConfirmTrim}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.trimmerDoneBtn}
            >
              <Text style={styles.trimmerDoneText}>Done</Text>
            </TouchableOpacity>
          </View>

          {/* Center: Square Album Artwork */}
          <View style={styles.trimmerArtworkWrap}>
            <Image
              source={{ uri: activeTrimTrack.artwork }}
              style={styles.trimmerArtworkImg}
              contentFit="cover"
            />
          </View>

          {/* Track Title & Artist (Crisp Dark Text) */}
          <Text style={styles.trimmerTrackTitleDark} numberOfLines={1}>
            {activeTrimTrack.title}
          </Text>
          <Text style={styles.trimmerArtistNameDark} numberOfLines={1}>
            {activeTrimTrack.artist}
          </Text>

          {/* Timeline Row: Duration Badge (15) | Progress Bar | Play/Pause Round Button */}
          <View style={styles.trimmerTimelineRow}>
            {/* Duration Pill (15s or 30s) */}
            <TouchableOpacity
              style={styles.durationPillLight}
              onPress={handleToggleDuration}
              activeOpacity={0.8}
            >
              <Text style={styles.durationPillTextLight}>{clipDurationSec}</Text>
            </TouchableOpacity>

            {/* Slider track bar */}
            <View style={styles.timelineBarWrapLight}>
              <View
                style={[
                  styles.timelineBarFillDark,
                  {
                    width: `${progressPct}%`,
                  },
                ]}
              />
            </View>

            {/* Play/Pause Round Button */}
            <TouchableOpacity
              style={styles.trimmerPlayRoundBtnDark}
              onPress={handleTogglePlayTrim}
              activeOpacity={0.85}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={18}
                color={colors.primaryText}
              />
            </TouchableOpacity>
          </View>

          {/* Waveform Scrubber with HOLLOW Frame Window */}
          <View
            style={styles.waveformContainer}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0) scrubberWidthRef.current = w;
            }}
            {...panResponder.panHandlers}
          >
            {/* Crisp Dark Waveform vertical bars */}
            <View style={styles.waveformBarsWrap}>
              {WAVEFORM_BARS.map((barHeight, idx) => {
                const barSec = (idx / WAVEFORM_BARS.length) * previewDurationSec;
                const isInSelectedRange =
                  barSec >= startTimeSec && barSec <= startTimeSec + clipDurationSec;

                return (
                  <View
                    key={idx}
                    style={[
                      styles.waveformBarDark,
                      { height: barHeight },
                      isInSelectedRange && styles.waveformBarDarkActive,
                    ]}
                  />
                );
              })}
            </View>

            {/* Draggable HOLLOW Window Frame:
                State 1 (Stationary): Instagram Gradient Border
                State 2 (Dragging): Solid Black High-Contrast Border
                Center is completely transparent so bars pass through clearly!
            */}
            <View
              style={[
                styles.hollowFrameContainer,
                {
                  left: `${leftPercent}%`,
                  width: `${windowWidthPercent}%`,
                },
              ]}
              pointerEvents="none"
            >
              {isDragging ? (
                // State 2: Solid Black Border when in motion
                <View style={styles.hollowFrameDraggingBorder} />
              ) : (
                // State 1: Instagram Gradient Border when stationary
                <View style={styles.hollowGradientFrame}>
                  {/* Top gradient edge */}
                  <LinearGradient
                    colors={['#F59E0B', '#EC4899', '#8B5CF6']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.hollowFrameEdgeH}
                  />
                  {/* Middle row with side borders and hollow center */}
                  <View style={styles.hollowFrameMiddleRow}>
                    <View style={[styles.hollowFrameEdgeV, { backgroundColor: '#F59E0B' }]} />
                    <View style={styles.hollowCenterVoid} />
                    <View style={[styles.hollowFrameEdgeV, { backgroundColor: '#8B5CF6' }]} />
                  </View>
                  {/* Bottom gradient edge */}
                  <LinearGradient
                    colors={['#F59E0B', '#EC4899', '#8B5CF6']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.hollowFrameEdgeH}
                  />
                </View>
              )}
            </View>
          </View>

          {/* Time range label */}
          <Text style={styles.timeRangeLabelDark}>
            {formatClipClock(startTimeSec)} — {formatClipClock(startTimeSec + clipDurationSec)}
          </Text>

          {/* "Change audio" Button at Bottom */}
          <TouchableOpacity
            style={styles.changeAudioBtnLight}
            onPress={() => {
              triggerHaptic();
              setStep('search');
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.changeAudioBtnTextDark}>Change audio</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={handleClose}
    >
      {step === 'search' ? renderSearchScreen() : renderTrimmerScreen()}
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  sheetHandleWrap: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  topSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  searchBarBox: {
    flex: 1,
    height: 42,
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '500',
    padding: 0,
  },
  topCloseBtn: {
    marginLeft: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBg,
  },
  tabBarWrap: {
    marginBottom: 10,
    maxHeight: 44,
  },
  tabBarScrollContainer: {
    paddingHorizontal: 16,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabBarContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 10,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  tabPillActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  tabPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  tabPillTextActive: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  artworkWrap: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    position: 'relative',
    marginRight: 12,
  },
  artworkImg: {
    width: '100%',
    height: '100%',
  },
  artworkPlayingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  trackTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  animatedEqualizerText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#38BDF8',
    marginRight: 4,
  },
  trackTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  trackTitleActive: {
    color: '#38BDF8',
  },
  trackArtist: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  bookmarkBtn: {
    padding: 6,
  },

  // Floating Mini-Player Styles
  miniPlayerWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 100,
  },
  miniPlayerBar: {
    backgroundColor: colors.heroCardBg,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  miniPlayerThumb: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#334155',
  },
  miniPlayerInfo: {
    flex: 1,
    marginLeft: 10,
    marginRight: 8,
  },
  miniPlayerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  miniPlayerArtist: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 1,
  },
  miniPlayerPauseBtn: {
    padding: 6,
    marginRight: 6,
  },
  miniPlayerNextBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Screen 2 Trimmer Styles
  trimmerContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'flex-end',
  },
  trimmerHeroBackground: {
    ...StyleSheet.absoluteFill,
  },
  trimmerHeroFallback: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#1E293B',
  },
  trimmerHeroDimmer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  trimmerCloseTopBtn: {
    position: 'absolute',
    left: 20,
    zIndex: 30,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trimmerSheetLight: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  trimmerSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 8,
  },
  trimmerTopBar: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  trimmerTrashBtn: {
    padding: 6,
  },
  trimmerDoneBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  trimmerDoneText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  trimmerArtworkWrap: {
    width: 60,
    height: 60,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    marginBottom: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  trimmerArtworkImg: {
    width: '100%',
    height: '100%',
  },
  trimmerTrackTitleDark: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  trimmerArtistNameDark: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 16,
  },
  trimmerTimelineRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
    paddingHorizontal: 8,
  },
  durationPillLight: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.outlineStroke,
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationPillTextLight: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  timelineBarWrapLight: {
    flex: 1,
    height: 4,
    backgroundColor: colors.border,
    borderRadius: 2,
    marginHorizontal: 14,
    overflow: 'hidden',
  },
  timelineBarFillDark: {
    height: '100%',
    backgroundColor: colors.primaryBg,
    borderRadius: 2,
  },
  trimmerPlayRoundBtnDark: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Waveform Scrubber
  waveformContainer: {
    width: '100%',
    height: 56,
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 4,
  },
  waveformBarsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
    paddingHorizontal: 8,
  },
  waveformBarDark: {
    width: 3,
    borderRadius: 1.5,
    backgroundColor: colors.border,
  },
  waveformBarDarkActive: {
    backgroundColor: colors.primaryBg,
  },

  // HOLLOW Scrubber Frame
  hollowFrameContainer: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    height: 52,
    borderRadius: 10,
    overflow: 'hidden',
  },
  hollowFrameDraggingBorder: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: colors.outlineStroke,
    backgroundColor: 'transparent',
  },
  hollowGradientFrame: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: 'transparent',
    justifyContent: 'space-between',
  },
  hollowFrameEdgeH: {
    height: 3,
    width: '100%',
  },
  hollowFrameMiddleRow: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hollowFrameEdgeV: {
    width: 3,
    height: '100%',
  },
  hollowCenterVoid: {
    flex: 1,
    backgroundColor: 'transparent',
  },

  timeRangeLabelDark: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 14,
  },
  changeAudioBtnLight: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 20,
  },
  changeAudioBtnTextDark: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
});
