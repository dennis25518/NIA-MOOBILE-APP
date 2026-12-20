import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import * as Haptics from 'expo-haptics';
import { useVideoPlayer } from 'expo-video';
import { useEventListener } from 'expo';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const FRAME_COUNT = 7;

interface VideoCoverPickerModalProps {
  visible: boolean;
  videoUri: string | null;
  currentCoverUri: string | null;
  onCancel: () => void;
  onDone: (coverUri: string) => void;
  inline?: boolean;
}

export const VideoCoverPickerModal: React.FC<VideoCoverPickerModalProps> = ({
  visible,
  videoUri,
  currentCoverUri,
  onCancel,
  onDone,
  inline = false,
}) => {
  const insets = useSafeAreaInsets();
  const [selectedCoverUri, setSelectedCoverUri] = useState<string | null>(
    currentCoverUri
  );
  const [frames, setFrames] = useState<string[]>([]);
  const [selectedFrameIndex, setSelectedFrameIndex] = useState<number>(0);
  const [isLoadingFrames, setIsLoadingFrames] = useState(false);
  const [durationMs, setDurationMs] = useState<number>(0);

  // Silent metadata player solely to inspect video duration when modal opens
  const metaPlayer = useVideoPlayer(
    visible && videoUri ? videoUri : null,
    (p) => {
      p.muted = true;
    }
  );

  useEventListener(metaPlayer, 'sourceLoad', ({ duration }) => {
    if (duration && duration > 0) {
      setDurationMs(Math.round(duration * 1000));
    }
  });

  useEffect(() => {
    if (!visible) return;
    setSelectedCoverUri(currentCoverUri);
    if (metaPlayer?.duration && metaPlayer.duration > 0) {
      setDurationMs(Math.round(metaPlayer.duration * 1000));
    }
  }, [visible, currentCoverUri, metaPlayer]);

  // Extract evenly spaced frames along the video for the bottom cover scrubber
  useEffect(() => {
    if (!visible || !videoUri) return;
    let cancelled = false;
    setIsLoadingFrames(true);

    (async () => {
      const totalMs = durationMs > 1200 ? durationMs : 12000;
      const generated: string[] = [];
      for (let i = 0; i < FRAME_COUNT; i++) {
        if (cancelled) return;
        const ratio = i / Math.max(1, FRAME_COUNT - 1);
        const timeMs = Math.max(150, Math.round(ratio * Math.max(totalMs - 300, 800)));
        try {
          const res = await VideoThumbnails.getThumbnailAsync(videoUri, {
            time: timeMs,
            quality: 0.72,
          });
          if (res?.uri) generated.push(res.uri);
        } catch {}
      }
      if (!cancelled) {
        setFrames(generated);
        setIsLoadingFrames(false);
        if (!currentCoverUri && generated[0]) {
          setSelectedCoverUri(generated[0]);
          setSelectedFrameIndex(0);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, videoUri, durationMs]);

  const handlePickFromGallery = async () => {
    try {
      Haptics.selectionAsync().catch(() => {});
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Needed', 'Please allow photo library access to choose a cover.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 0.9,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setSelectedCoverUri(res.assets[0].uri);
        setSelectedFrameIndex(-1);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not load cover photo.');
    }
  };

  if (!visible) return null;

  const content = (
    <View style={styles.root}>
      {/* Top Bar: Cancel | Edit cover | Done */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 14) },
        ]}
      >
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onCancel();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={styles.headerCancel}>Cancel</Text>
        </TouchableOpacity>

        <Text style={styles.headerTitle}>Edit cover</Text>

        <TouchableOpacity
          onPress={() => {
            const finalUri = selectedCoverUri || frames[0];
            if (!finalUri) {
              onCancel();
              return;
            }
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            onDone(finalUri);
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={styles.headerDone}>Done</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.helperSub}>
        Select a frame from your video or choose an image from your gallery.
      </Text>

      {/* Large Rounded Portrait Cover Preview */}
      <View style={styles.previewArea}>
        <View style={styles.previewPortraitCard}>
          {selectedCoverUri || frames[0] ? (
            <Image
              source={{ uri: selectedCoverUri || frames[0] }}
              style={styles.previewPortraitImg}
              contentFit="cover"
            />
          ) : (
            <ActivityIndicator size="small" color="#FFFFFF" />
          )}
        </View>
      </View>

      {/* Bottom Filmstrip Scrubber + Add from Gallery */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.filmstripRow}>
          {isLoadingFrames && frames.length === 0 ? (
            <View style={styles.filmstripLoader}>
              <ActivityIndicator size="small" color="#94A3B8" />
              <Text style={styles.filmstripLoaderText}>Loading video frames...</Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filmstripScroll}
            >
              {frames.map((frameUri, idx) => {
                const isActive =
                  selectedFrameIndex === idx || selectedCoverUri === frameUri;
                return (
                  <TouchableOpacity
                    key={`${idx}-${frameUri}`}
                    style={[
                      styles.frameTile,
                      isActive && styles.frameTileActive,
                    ]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setSelectedFrameIndex(idx);
                      setSelectedCoverUri(frameUri);
                    }}
                    activeOpacity={0.85}
                  >
                    <Image
                      source={{ uri: frameUri }}
                      style={styles.frameImg}
                      contentFit="cover"
                    />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>

        <TouchableOpacity
          style={styles.galleryCoverBtn}
          onPress={() => void handlePickFromGallery()}
          activeOpacity={0.85}
        >
          <Ionicons name="images-outline" size={18} color="#09090B" />
          <Text style={styles.galleryCoverBtnText}>Add from gallery</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  if (inline) {
    return <View style={styles.inlineHost}>{content}</View>;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onCancel}
    >
      {content}
    </Modal>
  );
};

const styles = StyleSheet.create({
  inlineHost: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    elevation: 50,
  },
  root: {
    flex: 1,
    backgroundColor: '#0A0A0B',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerCancel: {
    color: '#A1A1AA',
    fontSize: 15.5,
    fontWeight: '600',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  headerDone: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  helperSub: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 30,
    marginTop: 4,
    marginBottom: 12,
    lineHeight: 18,
  },
  previewArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  previewPortraitCard: {
    width: Math.min(250, Math.round(SCREEN_WIDTH * 0.64)),
    aspectRatio: 9 / 15.5,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#18181B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewPortraitImg: {
    width: '100%',
    height: '100%',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 16,
  },
  filmstripRow: {
    height: 68,
    justifyContent: 'center',
  },
  filmstripLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  filmstripLoaderText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '500',
  },
  filmstripScroll: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 2,
  },
  frameTile: {
    width: 50,
    height: 66,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    opacity: 0.72,
  },
  frameTileActive: {
    borderColor: '#FFFFFF',
    opacity: 1,
    transform: [{ scale: 1.04 }],
  },
  frameImg: {
    width: '100%',
    height: '100%',
  },
  galleryCoverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 14,
  },
  galleryCoverBtnText: {
    color: '#09090B',
    fontSize: 15,
    fontWeight: '700',
  },
});
