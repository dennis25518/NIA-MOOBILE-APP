import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
  Platform,
  Alert,
  Animated,
  PanResponder,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import {
  Query,
  AssetField,
  MediaType,
  getPermissionsAsync as getMediaPermissionsAsync,
  requestPermissionsAsync as requestMediaPermissionsAsync,
} from 'expo-media-library';
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
  CameraType,
  CameraMode,
} from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoTrimModal } from '../common/VideoTrimModal';

interface Step1MediaPickerProps {
  selectedPhotos: string[];
  setSelectedPhotos: React.Dispatch<React.SetStateAction<string[]>>;
  selectedVideoUri?: string | null;
  setSelectedVideoUri?: React.Dispatch<React.SetStateAction<string | null>>;
  onClose: () => void;
  onNext: () => void;
  onOpenGallery?: () => void;
  lockedMediaKind?: 'photo' | 'video';
  mode?: 'post' | 'story';
  onStoryMediaCaptured?: (uri: string, mediaType?: 'image' | 'video') => void;
}

export const Step1MediaPicker: React.FC<Step1MediaPickerProps> = ({
  selectedPhotos,
  setSelectedPhotos,
  selectedVideoUri = null,
  setSelectedVideoUri,
  onClose,
  onNext,
  onOpenGallery,
  lockedMediaKind,
  mode = 'post',
  onStoryMediaCaptured,
}) => {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);

  const [permission, requestPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [torch, setTorch] = useState<boolean>(false);
  const [latestGalleryUri, setLatestGalleryUri] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [captureMode, setCaptureMode] = useState<CameraMode>(
    lockedMediaKind === 'video' ? 'video' : 'picture'
  );
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [pendingTrimVideo, setPendingTrimVideo] = useState<{
    uri: string;
    durationMs?: number | null;
    targetMode: 'post' | 'story';
  } | null>(null);

  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isLongPressRecordingRef = useRef<boolean>(false);
  const pendingAutoRecordRef = useRef<boolean>(false);
  const isCameraReadyRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);

  const MODE_ITEM_WIDTH = 72;
  const modeSliderX = useRef(new Animated.Value(MODE_ITEM_WIDTH / 2)).current;
  const captureModeRef = useRef<CameraMode>(captureMode);
  captureModeRef.current = captureMode;

  useEffect(() => {
    Animated.spring(modeSliderX, {
      toValue: captureMode === 'picture' ? MODE_ITEM_WIDTH / 2 : -MODE_ITEM_WIDTH / 2,
      friction: 9,
      tension: 110,
      useNativeDriver: true,
    }).start();
  }, [captureMode, modeSliderX]);

  const maxRecordSeconds = mode === 'story' ? 30 : 60;

  const formatRecordTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const clearRecordingTimer = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setRecordingSeconds(0);
  };

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (isRecordingRef.current) {
        try {
          cameraRef.current?.stopRecording();
        } catch {}
      }
    };
  }, []);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    (async () => {
      try {
        const { status } = await getMediaPermissionsAsync();
        let granted = status === 'granted';
        if (!granted) {
          const req = await requestMediaPermissionsAsync();
          granted = req.status === 'granted';
        }
        if (granted) {
          const assets = await new Query()
            .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
            .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
            .limit(1)
            .exe();
          if (assets && assets.length > 0 && assets[0]) {
            const uri = await assets[0].getUri();
            if (uri) {
              setLatestGalleryUri(uri);
            }
          }
        }
      } catch {
        // Gracefully ignore
      }
    })();
  }, []);

  const ensureMicPermission = async (): Promise<boolean> => {
    if (micPermission?.granted) return true;
    const req = await requestMicPermission();
    if (req.granted) return true;
    Alert.alert('Microphone Needed', 'Please allow microphone access to record video with sound.');
    return false;
  };

  const selectCaptureMode = useCallback(
    async (next: CameraMode) => {
      if (isRecordingRef.current || captureModeRef.current === next) return;
      if (lockedMediaKind === 'photo' && next === 'video') return;
      if (lockedMediaKind === 'video' && next === 'picture') return;
      triggerHaptic();
      if (next === 'video') {
        await ensureMicPermission();
      }
      setCaptureMode(next);
    },
    [micPermission?.granted, lockedMediaKind]
  );

  useEffect(() => {
    if (lockedMediaKind === 'video') {
      setCaptureMode('video');
      void ensureMicPermission();
    } else if (lockedMediaKind === 'photo') {
      setCaptureMode('picture');
    }
  }, [lockedMediaKind]);

  const selectCaptureModeRef = useRef(selectCaptureMode);
  selectCaptureModeRef.current = selectCaptureMode;

  const modePanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        !isRecordingRef.current &&
        Math.abs(gesture.dx) > 8 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderMove: (_evt, gesture) => {
        const base =
          captureModeRef.current === 'picture' ? MODE_ITEM_WIDTH / 2 : -MODE_ITEM_WIDTH / 2;
        const clamped = Math.max(-MODE_ITEM_WIDTH / 2, Math.min(MODE_ITEM_WIDTH / 2, base + gesture.dx));
        modeSliderX.setValue(clamped);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const current = captureModeRef.current;
        if (gesture.dx < -16 && current !== 'video') {
          void selectCaptureModeRef.current('video');
        } else if (gesture.dx > 16 && current !== 'picture') {
          void selectCaptureModeRef.current('picture');
        } else {
          Animated.spring(modeSliderX, {
            toValue: current === 'picture' ? MODE_ITEM_WIDTH / 2 : -MODE_ITEM_WIDTH / 2,
            friction: 9,
            tension: 110,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        const current = captureModeRef.current;
        Animated.spring(modeSliderX, {
          toValue: current === 'picture' ? MODE_ITEM_WIDTH / 2 : -MODE_ITEM_WIDTH / 2,
          friction: 9,
          tension: 110,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const stopRecording = () => {
    pendingAutoRecordRef.current = false;
    if (!isRecordingRef.current) return;
    try {
      cameraRef.current?.stopRecording();
    } catch {}
  };

  const startRecording = async () => {
    if (!cameraRef.current || isRecordingRef.current || isCapturing) return;
    const hasMic = await ensureMicPermission();
    if (!hasMic || !cameraRef.current) {
      isLongPressRecordingRef.current = false;
      pendingAutoRecordRef.current = false;
      return;
    }

    try {
      isRecordingRef.current = true;
      setIsRecording(true);
      setRecordingSeconds(0);
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => Math.min(prev + 1, maxRecordSeconds));
      }, 1000);

      const video = await cameraRef.current.recordAsync({
        maxDuration: maxRecordSeconds,
      });

      if (video?.uri) {
        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
        if (mode === 'story' && onStoryMediaCaptured) {
          onStoryMediaCaptured(video.uri, 'video');
        } else {
          setSelectedVideoUri?.(video.uri);
        }
      }
    } catch (err: any) {
      if (err?.message && !String(err.message).toLowerCase().includes('stopped')) {
        Alert.alert('Recording Error', err.message || 'Could not record video.');
      }
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
      isLongPressRecordingRef.current = false;
      pendingAutoRecordRef.current = false;
      clearRecordingTimer();
    }
  };

  const handleCameraReady = () => {
    isCameraReadyRef.current = true;
    if (pendingAutoRecordRef.current && captureMode === 'video' && !isRecordingRef.current) {
      pendingAutoRecordRef.current = false;
      startRecording();
    }
  };

  useEffect(() => {
    if (captureMode !== 'video' || !pendingAutoRecordRef.current || isRecordingRef.current) return;
    const fallbackTimer = setTimeout(() => {
      if (pendingAutoRecordRef.current && !isRecordingRef.current) {
        pendingAutoRecordRef.current = false;
        startRecording();
      }
    }, 260);
    return () => clearTimeout(fallbackTimer);
  }, [captureMode]);

  const handleCapturePhoto = async () => {
    if (!cameraRef.current || isCapturing || isRecordingRef.current) return;
    try {
      setIsCapturing(true);
      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });

      if (photo?.uri) {
        if (mode === 'story' && onStoryMediaCaptured) {
          triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
          onStoryMediaCaptured(photo.uri);
        } else {
          setSelectedPhotos((prev) => [...prev, photo.uri]);
          triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
        }
      }
    } catch (err: any) {
      Alert.alert('Camera Error', err.message || 'Could not take photo.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handlePickFromGallery = async () => {
    triggerHaptic();
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Media library access is required to choose photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: mode === 'post',
        selectionLimit: mode === 'post' ? 10 : 1,
        quality: 0.85,
        videoMaxDuration: mode === 'story' ? 30 : 60,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
        videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        if (mode === 'story' && onStoryMediaCaptured && result.assets[0]?.uri) {
          const asset = result.assets[0];
          if (asset.type === 'video') {
            if (asset.duration && asset.duration > 30500) {
              setPendingTrimVideo({
                uri: asset.uri,
                durationMs: asset.duration,
                targetMode: 'story',
              });
              return;
            }
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            onStoryMediaCaptured(asset.uri, 'video');
          } else {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            onStoryMediaCaptured(asset.uri, 'image');
          }
        } else {
          const videoAssets = result.assets.filter((a) => a.type === 'video');
          const imageAssets = result.assets.filter((a) => a.type !== 'video');

          if (imageAssets.length > 0) {
            const newUris = imageAssets.map((asset) => asset.uri);
            setSelectedPhotos((prev) => [...prev, ...newUris]);
          }

          if (videoAssets.length > 0) {
            const v = videoAssets[0];
            if (v.duration && v.duration > 60500) {
              setPendingTrimVideo({
                uri: v.uri,
                durationMs: v.duration,
                targetMode: 'post',
              });
              return;
            }
            setSelectedVideoUri?.(v.uri);
          }

          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
        }
      }
    } catch (err: any) {
      Alert.alert('Gallery Error', err.message || 'Could not pick photos.');
    }
  };

  const handleRemovePhoto = (index: number) => {
    triggerHaptic();
    setSelectedPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const handleToggleFacing = () => {
    triggerHaptic();
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
  };

  const handleToggleTorch = () => {
    triggerHaptic();
    setTorch((prev) => !prev);
  };

  const hasPhotos = selectedPhotos.length > 0 || Boolean(selectedVideoUri);

  return (
    <View style={styles.cameraContainer}>
      {/* Full-screen Camera Viewfinder or Permission fallback */}
      {permission === null ? (
        <View style={StyleSheet.absoluteFill} />
      ) : permission.granted ? (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          enableTorch={torch}
          mode={captureMode}
          videoQuality="720p"
          onCameraReady={handleCameraReady}
        />
      ) : (
        <View style={styles.cameraPermissionBox}>
          <Ionicons name="camera-outline" size={54} color="#94A3B8" style={{ marginBottom: 16 }} />
          <Text style={styles.cameraPermissionTitle}>Camera Access Required</Text>
          <Text style={styles.cameraPermissionSub}>
            {mode === 'story'
              ? 'Capture a photo or short video for your 24h story, or choose one from your gallery.'
              : 'Snap photos directly of your product or choose existing photos from your gallery.'}
          </Text>
          <TouchableOpacity style={styles.cameraPermissionBtn} onPress={requestPermission}>
            <Text style={styles.cameraPermissionBtnText}>Allow Camera Access</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.cameraGalleryFallbackBtn} onPress={onOpenGallery || handlePickFromGallery}>
            <Ionicons name="images-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.cameraGalleryFallbackText}>Select From Photo Gallery</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* TOP BAR OVERLAY */}
      <View style={[styles.cameraTopBar, { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 20) }]}>
        <TouchableOpacity
          style={styles.cameraIconBtn}
          disabled={isRecording}
          onPress={() => {
            if (isRecording) return;
            triggerHaptic();
            onClose();
          }}
        >
          <Ionicons name="close" size={26} color={isRecording ? 'rgba(255,255,255,0.4)' : '#FFFFFF'} />
        </TouchableOpacity>

        {isRecording ? (
          <View style={styles.cameraTopCenterBadgeRecording}>
            <View style={styles.recordingPulseDot} />
            <Text style={styles.cameraTopBadgeText}>
              {formatRecordTime(recordingSeconds)} / {formatRecordTime(maxRecordSeconds)}
            </Text>
          </View>
        ) : (
          <View style={styles.cameraTopCenterBadge}>
            <Text style={styles.cameraTopBadgeText}>
              {mode === 'story'
                ? 'New Story'
                : selectedPhotos.length > 0
                ? `${selectedPhotos.length} Photo${selectedPhotos.length > 1 ? 's' : ''}`
                : selectedVideoUri
                ? '1 Video'
                : 'New Post'}
            </Text>
          </View>
        )}

        <View style={styles.cameraTopRightGroup}>
          <TouchableOpacity style={styles.cameraIconBtn} onPress={handleToggleTorch}>
            <Ionicons name={torch ? 'flash' : 'flash-off'} size={22} color={torch ? '#F59E0B' : '#FFFFFF'} />
          </TouchableOpacity>
          {!isRecording && (
            <TouchableOpacity style={styles.cameraIconBtn} onPress={handleToggleFacing}>
              <Ionicons name="camera-reverse-outline" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* BOTTOM CONTROLS OVERLAY */}
      <View style={[styles.cameraBottomBar, { paddingBottom: Math.max(insets.bottom, 18) }]}>
        {/* Thumbnails preview strip (Post mode only) */}
        {mode === 'post' && hasPhotos && (
          <View style={styles.cameraPreviewReelWrap}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cameraPreviewReel}>
              {Boolean(selectedVideoUri) && (
                <View style={styles.previewVideoChip}>
                  <Ionicons name="videocam" size={18} color="#FFFFFF" />
                  <Text style={styles.previewVideoChipText}>VIDEO</Text>
                  <TouchableOpacity
                    style={styles.previewThumbRemoveBtn}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedVideoUri?.(null);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              )}
              {selectedPhotos.map((uri, idx) => (
                <View key={idx} style={styles.previewThumbContainer}>
                  <Image source={{ uri }} style={styles.previewThumbImage} />
                  <TouchableOpacity
                    style={styles.previewThumbRemoveBtn}
                    onPress={() => handleRemovePhoto(idx)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                  <View style={styles.previewThumbIndexBadge}>
                    <Text style={styles.previewThumbIndexText}>{idx + 1}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* MAIN ACTIONS ROW: Gallery | Shutter | Next */}
        <View style={styles.cameraActionRow}>
          {/* Gallery Button */}
          <TouchableOpacity
            style={[styles.galleryTriggerBtn, isRecording && { opacity: 0.35 }]}
            onPress={onOpenGallery || handlePickFromGallery}
            disabled={isRecording}
            activeOpacity={0.8}
          >
            <View style={styles.galleryIconWrap}>
              {latestGalleryUri ? (
                <Image source={{ uri: latestGalleryUri }} style={styles.galleryThumbImg} contentFit="cover" />
              ) : mode === 'post' && selectedPhotos.length > 0 ? (
                <Image source={{ uri: selectedPhotos[selectedPhotos.length - 1] }} style={styles.galleryThumbImg} contentFit="cover" />
              ) : mode === 'post' && selectedVideoUri ? (
                <Ionicons name="videocam" size={24} color="#FFFFFF" />
              ) : (
                <Ionicons name="images" size={24} color="#FFFFFF" />
              )}
            </View>
            <Text style={styles.galleryTriggerLabel}>Gallery</Text>
          </TouchableOpacity>

          {/* Large Dual-Action Shutter Button (Tap Photo / Hold or Tap Video) */}
          <Pressable
            style={[
              styles.shutterOuterRing,
              isRecording && styles.shutterOuterRingRecording,
              isCapturing && { transform: [{ scale: 0.92 }] },
            ]}
            delayLongPress={260}
            onPress={() => {
              if (!permission?.granted || isCapturing) return;
              if (isRecording) {
                stopRecording();
              } else if (captureMode === 'video') {
                startRecording();
              } else {
                handleCapturePhoto();
              }
            }}
            onLongPress={async () => {
              if (!permission?.granted || isRecording || isCapturing) return;
              isLongPressRecordingRef.current = true;
              if (captureMode === 'video') {
                startRecording();
              } else {
                const ok = await ensureMicPermission();
                if (!ok) {
                  isLongPressRecordingRef.current = false;
                  return;
                }
                pendingAutoRecordRef.current = true;
                setCaptureMode('video');
              }
            }}
            onPressOut={() => {
              if (pendingAutoRecordRef.current) {
                pendingAutoRecordRef.current = false;
                isLongPressRecordingRef.current = false;
                return;
              }
              if (isLongPressRecordingRef.current && isRecordingRef.current) {
                stopRecording();
              }
            }}
            disabled={isCapturing || !permission?.granted}
          >
            <View
              style={[
                styles.shutterInnerCircle,
                captureMode === 'video' && !isRecording && styles.shutterInnerVideoIdle,
                isRecording && styles.shutterInnerRecordingStop,
              ]}
            />
          </Pressable>

          {/* Next Button (Post mode) or symmetric spacer (Story mode) */}
          {mode === 'post' ? (
            <TouchableOpacity
              style={[
                styles.cameraNextBtn,
                (!hasPhotos || isRecording) && styles.cameraNextBtnDisabled,
                isRecording && { opacity: 0.35 },
              ]}
              onPress={() => {
                if (!hasPhotos || isRecording) {
                  Alert.alert('Media Required', 'Please snap or select at least 1 photo or short video for your listing.');
                  return;
                }
                triggerHaptic();
                onNext();
              }}
              disabled={!hasPhotos || isRecording}
              activeOpacity={0.85}
            >
              <Text style={[styles.cameraNextBtnText, !hasPhotos && styles.cameraNextBtnTextDisabled]}>Next</Text>
              <Ionicons
                name="arrow-forward"
                size={17}
                color={hasPhotos ? '#0F172A' : '#64748B'}
                style={{ marginLeft: 4 }}
              />
            </TouchableOpacity>
          ) : (
            <View style={styles.cameraRightSpacer} />
          )}
        </View>

        {/* SLIDABLE PHOTO / VIDEO MODE WORDS BELOW SHUTTER (hidden when mode is locked) */}
        {permission?.granted && !lockedMediaKind && (
          <View
            style={[styles.modeSliderArea, isRecording && { opacity: 0.35 }]}
            pointerEvents={isRecording ? 'none' : 'auto'}
            {...modePanResponder.panHandlers}
          >
            <Animated.View
              style={[
                styles.modeSliderTrack,
                { transform: [{ translateX: modeSliderX }] },
              ]}
            >
              <TouchableOpacity
                style={styles.modeWordSlot}
                onPress={() => void selectCaptureMode('picture')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.modeWordText,
                    captureMode === 'picture' && styles.modeWordTextActive,
                  ]}
                >
                  Photo
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modeWordSlot}
                onPress={() => void selectCaptureMode('video')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.modeWordText,
                    captureMode === 'video' && styles.modeWordTextActive,
                  ]}
                >
                  Video
                </Text>
              </TouchableOpacity>
            </Animated.View>
          </View>
        )}
      </View>

      <VideoTrimModal
        inline={true}
        visible={Boolean(pendingTrimVideo)}
        videoUri={pendingTrimVideo?.uri || null}
        initialDurationMs={pendingTrimVideo?.durationMs}
        maxDurationSec={pendingTrimVideo?.targetMode === 'story' ? 30 : 60}
        modeLabel={pendingTrimVideo?.targetMode === 'story' ? 'Story' : 'Post'}
        onCancel={() => setPendingTrimVideo(null)}
        onConfirm={(trimmedUri) => {
          const target = pendingTrimVideo?.targetMode;
          setPendingTrimVideo(null);
          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
          if (target === 'story') {
            onStoryMediaCaptured?.(trimmedUri, 'video');
          } else {
            setSelectedVideoUri?.(trimmedUri);
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  cameraContainer: {
    flex: 1,
    backgroundColor: '#000000',
    position: 'relative',
  },
  cameraPermissionBox: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  cameraPermissionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 8,
    textAlign: 'center',
  },
  cameraPermissionSub: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  cameraPermissionBtn: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
    width: '100%',
    alignItems: 'center',
    marginBottom: 12,
  },
  cameraPermissionBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  cameraGalleryFallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#334155',
    width: '100%',
  },
  cameraGalleryFallbackText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  cameraTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 10,
  },
  cameraIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraTopCenterBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginTop: 6,
  },
  cameraTopCenterBadgeRecording: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(220, 38, 38, 0.88)',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    marginTop: 6,
    gap: 7,
  },
  recordingPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  cameraTopBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cameraTopRightGroup: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  cameraBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: 'rgba(0,0,0,0.4)',
    zIndex: 10,
  },
  cameraPreviewReelWrap: {
    marginBottom: 16,
  },
  cameraPreviewReel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewThumbContainer: {
    width: 60,
    height: 60,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  previewThumbImage: {
    width: '100%',
    height: '100%',
  },
  previewThumbRemoveBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    borderRadius: 10,
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewThumbIndexBadge: {
    position: 'absolute',
    bottom: 2,
    left: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  previewThumbIndexText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  previewVideoChip: {
    width: 58,
    height: 58,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#1E293B',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  previewVideoChipText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 2,
    letterSpacing: 0.6,
  },
  cameraActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  galleryTriggerBtn: {
    alignItems: 'center',
    width: 70,
  },
  galleryIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  galleryThumbImg: {
    width: '100%',
    height: '100%',
  },
  galleryTriggerLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
    marginTop: 4,
  },
  shutterOuterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  shutterOuterRingRecording: {
    borderColor: '#EF4444',
    transform: [{ scale: 1.08 }],
  },
  shutterInnerCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
  },
  shutterInnerVideoIdle: {
    backgroundColor: '#EF4444',
  },
  shutterInnerRecordingStop: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#EF4444',
  },
  modeSliderArea: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    height: 28,
  },
  modeSliderTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 144,
  },
  modeWordSlot: {
    width: 72,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  modeWordText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.45)',
    letterSpacing: 0.3,
  },
  modeWordTextActive: {
    fontWeight: '800',
    color: '#FFFFFF',
  },
  cameraNextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 22,
    width: 80,
  },
  cameraNextBtnDisabled: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  cameraNextBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  cameraNextBtnTextDisabled: {
    color: '#64748B',
  },
  cameraRightSpacer: {
    width: 70,
  },
});
