import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  Alert,
  Dimensions,
  BackHandler,
  ActivityIndicator,
  Keyboard,
  PanResponder,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { MusicTrack } from '../../lib/media/musicService';
import { MusicPickerModal } from './MusicPickerModal';
import { StoryItem } from './StoryViewerModal';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { publishStoryToDb } from '../../lib/media/storyService';
import { enqueueUploadJob } from '../../lib/media/uploadQueue';
import { StoryVideoLayer } from './StoryVideoLayer';
import {
  StoryOverlayCanvas,
  StoryOverlayItem,
  StoryTextOverlay,
  StoryFontId,
  StoryTextBgStyle,
  StoryTextAlign,
  STORY_FONT_PRESETS,
  STORY_TEXT_COLORS,
  getStoryTextAppearance,
} from './StoryOverlayCanvas';
import { StoryMusicPill } from './StoryMusicPill';
import { StoryStickerSheet } from './StoryStickerSheet';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface CreateStoryModalProps {
  visible: boolean;
  onClose: () => void;
  currentSeller: SellerProfile | null;
  sellerListings: any[];
  onPublishStory: (story: StoryItem) => void;
  inline?: boolean;
  initialMediaUri?: string | null;
  initialMediaType?: 'image' | 'video';
  initialLinkedListing?: any | null;
  initialMusicTrack?: MusicTrack | null;
  repostMode?: boolean;
  onBackToCamera?: () => void;
}

const formatTzs = (amount: number | string | undefined | null) => {
  if (amount === undefined || amount === null) return '0 TZS';
  const num = typeof amount === 'string' ? parseFloat(amount.replace(/[^0-9.]/g, '')) : amount;
  if (isNaN(num)) return '0 TZS';
  return `${num.toLocaleString('en-US')} TZS`;
};

const resolveMediaType = (uri?: string | null, explicit?: 'image' | 'video'): 'image' | 'video' => {
  if (explicit) return explicit;
  if (!uri) return 'image';
  const lower = uri.split('?')[0].toLowerCase();
  return lower.endsWith('.mp4') || lower.endsWith('.mov') || lower.endsWith('.webm') ? 'video' : 'image';
};

export const CreateStoryModal: React.FC<CreateStoryModalProps> = ({
  visible,
  onClose,
  currentSeller,
  sellerListings,
  onPublishStory,
  inline = false,
  initialMediaUri = null,
  initialMediaType,
  initialLinkedListing = null,
  initialMusicTrack = null,
  repostMode = false,
  onBackToCamera,
}) => {
  const insets = useSafeAreaInsets();

  const [mediaUri, setMediaUri] = useState<string | null>(initialMediaUri);
  const [mediaType, setMediaType] = useState<'image' | 'video'>(() =>
    resolveMediaType(initialMediaUri, initialMediaType)
  );
  const [overlays, setOverlays] = useState<StoryOverlayItem[]>([]);
  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftFontId, setDraftFontId] = useState<StoryFontId>('classic');
  const [draftColor, setDraftColor] = useState<string>('#FFFFFF');
  const [draftBgStyle, setDraftBgStyle] = useState<StoryTextBgStyle>('glass');
  const [draftAlign, setDraftAlign] = useState<StoryTextAlign>('center');
  const [draftFontSize, setDraftFontSize] = useState<number>(26);
  const [showStickerSheet, setShowStickerSheet] = useState(false);
  const [isDraggingOverlay, setIsDraggingOverlay] = useState(false);
  const [musicTrack, setMusicTrack] = useState<MusicTrack | null>(initialMusicTrack);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [linkedListing, setLinkedListing] = useState<any | null>(initialLinkedListing);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [repostStyle, setRepostStyle] = useState<'framed' | 'minimal'>('framed');
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [editorLayoutHeight, setEditorLayoutHeight] = useState(0);
  const editorBaseHeightRef = useRef(0);

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(Math.max(0, e.endCoordinates?.height || 0));
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    const onChangeFrame =
      Platform.OS === 'ios'
        ? Keyboard.addListener('keyboardWillChangeFrame', (e) => {
            const winH = Dimensions.get('window').height;
            const screenY = e.endCoordinates?.screenY ?? winH;
            setKeyboardHeight(Math.max(0, winH - screenY));
          })
        : null;
    return () => {
      onShow.remove();
      onHide.remove();
      onChangeFrame?.remove();
    };
  }, [visible]);

  const androidAlreadyResized =
    Platform.OS === 'android' &&
    keyboardHeight > 0 &&
    editorBaseHeightRef.current > 0 &&
    editorLayoutHeight > 0 &&
    editorBaseHeightRef.current - editorLayoutHeight > keyboardHeight * 0.45;
  const effectiveEditorKeyboardPad =
    keyboardHeight <= 0 ? 0 : androidAlreadyResized ? 0 : keyboardHeight;

  const fontSizeRef = useRef(draftFontSize);
  fontSizeRef.current = draftFontSize;
  const startFontSizeRef = useRef(26);

  const fontSizePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        startFontSizeRef.current = fontSizeRef.current;
      },
      onPanResponderMove: (_evt, gesture) => {
        const nextSize = Math.round(
          Math.max(18, Math.min(42, startFontSizeRef.current - gesture.dy / 5))
        );
        setDraftFontSize(nextSize);
      },
    })
  ).current;

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const handleConfirmDiscard = () => {
    setShowDiscardDialog(false);
    if (repostMode) {
      onClose();
    } else if (onBackToCamera) {
      onBackToCamera();
    } else {
      onClose();
    }
  };

  const handleRequestExit = () => {
    triggerHaptic();
    if (showDiscardDialog) {
      setShowDiscardDialog(false);
      return;
    }
    if (showStickerSheet) {
      setShowStickerSheet(false);
      return;
    }
    if (isEditingCaption) {
      setIsEditingCaption(false);
      return;
    }
    if (mediaUri) {
      setShowDiscardDialog(true);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!visible || !inline) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleRequestExit();
      return true;
    });
    return () => sub.remove();
  }, [visible, inline, mediaUri, showDiscardDialog, showStickerSheet, isEditingCaption]);

  useEffect(() => {
    if (visible) {
      if (initialMediaUri) {
        setMediaUri(initialMediaUri);
        setMediaType(resolveMediaType(initialMediaUri, initialMediaType));
      }
      if (initialLinkedListing) {
        setLinkedListing(initialLinkedListing);
      }
      setMusicTrack(initialMusicTrack || null);
      setRepostStyle('framed');
      setShowDiscardDialog(false);
    } else if (!visible) {
      setMediaUri(null);
      setMediaType('image');
      setOverlays([]);
      setIsEditingCaption(false);
      setEditingTextId(null);
      setDraftText('');
      setShowStickerSheet(false);
      setIsDraggingOverlay(false);
      setMusicTrack(null);
      setShowMusicPicker(false);
      setLinkedListing(null);
      setShowProductPicker(false);
      setRepostStyle('framed');
      setShowDiscardDialog(false);
    }
  }, [visible, initialMediaUri, initialMediaType, initialLinkedListing, initialMusicTrack]);

  const [isPublishing, setIsPublishing] = useState(false);

  const openNewTextComposer = () => {
    triggerHaptic();
    setShowStickerSheet(false);
    setEditingTextId(null);
    setDraftText('');
    setDraftFontId('classic');
    setDraftColor('#FFFFFF');
    setDraftBgStyle('glass');
    setDraftAlign('center');
    setDraftFontSize(26);
    setIsEditingCaption(true);
  };

  const openEditTextComposer = (item: StoryTextOverlay) => {
    triggerHaptic();
    setShowStickerSheet(false);
    setEditingTextId(item.id);
    setDraftText(item.text);
    setDraftFontId(item.fontId);
    setDraftColor(item.color);
    setDraftBgStyle(item.bgStyle);
    setDraftAlign(item.align);
    setDraftFontSize(item.fontSize);
    setIsEditingCaption(true);
  };

  const handleCommitTextDraft = () => {
    triggerHaptic();
    Keyboard.dismiss();
    const cleaned = draftText.trim();
    if (editingTextId) {
      if (!cleaned) {
        setOverlays((prev) => prev.filter((o) => o.id !== editingTextId));
      } else {
        setOverlays((prev) =>
          prev.map((o) =>
            o.id === editingTextId && o.kind === 'text'
              ? {
                  ...o,
                  text: cleaned,
                  fontId: draftFontId,
                  color: draftColor,
                  bgStyle: draftBgStyle,
                  align: draftAlign,
                  fontSize: draftFontSize,
                }
              : o
          )
        );
      }
    } else if (cleaned) {
      const nextItem: StoryTextOverlay = {
        id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'text',
        text: cleaned,
        x: 0.5,
        y: 0.44,
        fontId: draftFontId,
        color: draftColor,
        bgStyle: draftBgStyle,
        align: draftAlign,
        fontSize: draftFontSize,
      };
      setOverlays((prev) => [...prev, nextItem]);
    }
    setEditingTextId(null);
    setDraftText('');
    setIsEditingCaption(false);
  };

  const cycleDraftBgStyle = () => {
    triggerHaptic();
    const order: StoryTextBgStyle[] = ['glass', 'solid', 'invert', 'none'];
    const idx = order.indexOf(draftBgStyle);
    setDraftBgStyle(order[(idx + 1) % order.length]);
  };

  const cycleDraftAlign = () => {
    triggerHaptic();
    const order: StoryTextAlign[] = ['center', 'left', 'right'];
    const idx = order.indexOf(draftAlign);
    setDraftAlign(order[(idx + 1) % order.length]);
  };

  const handleShareStory = () => {
    if (!mediaUri || isPublishing) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);

    const capturedMediaUri = mediaUri;
    const capturedMediaType = mediaType;
    const capturedOverlays = [...overlays];
    const firstText = capturedOverlays.find((o): o is StoryTextOverlay => o.kind === 'text');
    const capturedCaption = firstText?.text?.trim() || undefined;
    const capturedMusic = musicTrack;
    const capturedListing = linkedListing;
    const capturedIsRepost = Boolean(repostMode && linkedListing);
    const capturedRepostStyle = repostStyle;
    const capturedSellerId = currentSeller?.id;
    const capturedSellerName = currentSeller?.full_name || 'Your story';
    const capturedSellerAvatar = currentSeller?.avatar_url || null;
    const capturedOnPublishStory = onPublishStory;

    setIsPublishing(true);

    enqueueUploadJob({
      type: 'story',
      title: 'Story',
      initialStage:
        capturedMediaType === 'video' ? 'Preparing story video...' : 'Uploading story...',
      thumbnailUri: capturedMediaType === 'image' ? capturedMediaUri : null,
      doneStage: 'Story live!',
      runner: async ({ setStage, setProgress }) => {
        let publishedStory: StoryItem | null = null;
        if (capturedSellerId) {
          publishedStory = await publishStoryToDb({
            sellerId: capturedSellerId,
            sellerName: capturedSellerName,
            sellerAvatar: capturedSellerAvatar,
            localMediaUri: capturedMediaUri,
            mediaType: capturedMediaType,
            caption: capturedCaption,
            musicTrack: capturedMusic,
            linkedListing: capturedListing,
            isRepostCard: capturedIsRepost,
            repostStyle: capturedIsRepost ? capturedRepostStyle : 'framed',
            overlays: capturedOverlays,
            onStage: setStage,
            onProgress: setProgress,
            throwOnError: true,
          });
          if (!publishedStory) {
            throw new Error(
              'Could not upload your story. Please check your connection and try again.'
            );
          }
        }

        const finalStory: StoryItem = publishedStory || {
          id: `user-story-${Date.now()}`,
          sellerId: capturedSellerId || 'me',
          sellerName: capturedSellerName,
          sellerAvatar: capturedSellerAvatar,
          mediaUri: capturedMediaUri,
          mediaType: capturedMediaType,
          caption: capturedCaption,
          overlays: capturedOverlays,
          musicTrack: capturedMusic,
          linkedListing: capturedListing,
          isRepostCard: capturedIsRepost,
          repostStyle: capturedIsRepost ? capturedRepostStyle : undefined,
          createdAt: new Date().toISOString(),
          viewsCount: 0,
          isOwnStory: true,
        };

        capturedOnPublishStory(finalStory);
      },
    });

    setIsPublishing(false);
    onClose();
  };

  if (!visible || !mediaUri) return null;

  const content = (
      <View style={styles.root}>
          {/* FULL-SCREEN 9:16 STORY STUDIO */}
          <View style={styles.studioContainer}>
            {/* Full-bleed Video or Photo Canvas (Blurred Ambient Canvas when Reposting a Listing) */}
            {mediaType === 'video' && !(repostMode && linkedListing) ? (
              <StoryVideoLayer
                uri={mediaUri}
                style={styles.canvasImage}
                paused={showMusicPicker || showProductPicker || showDiscardDialog || isPublishing}
                muted={Boolean(musicTrack)}
                loop={true}
              />
            ) : (
              <Image
                source={{ uri: mediaUri }}
                style={styles.canvasImage}
                contentFit="cover"
                blurRadius={repostMode && linkedListing ? 35 : 0}
              />
            )}
            {repostMode && linkedListing && (
              <View style={styles.repostAmbientScrim} pointerEvents="none" />
            )}

            {/* INSTAGRAM-STYLE 2-STATE REPOST CARD (Tap Card to Toggle Framed vs Minimal) */}
            {repostMode && linkedListing && (() => {
              const postOwner = linkedListing.sellers || {};
              const ownerName = postOwner.full_name || linkedListing.seller_name || currentSeller?.full_name || 'Nia Seller';
              const ownerAvatar = postOwner.avatar_url || null;
              const ownerVerified = Boolean(postOwner.is_verified);
              const ownerHandle = '@' + ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '');

              return (
                <View style={styles.repostCardCenterWrap} pointerEvents="box-none">
                  <TouchableOpacity
                    activeOpacity={0.92}
                    onPress={() => {
                      triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
                      setRepostStyle((prev) => (prev === 'framed' ? 'minimal' : 'framed'));
                    }}
                  >
                    {repostStyle === 'framed' ? (
                      <View style={styles.repostFramedCard}>
                        {/* Top White Boundary: Post Owner Identity */}
                        <View style={styles.repostCardHeader}>
                          {ownerAvatar ? (
                            <Image source={{ uri: ownerAvatar }} style={styles.repostOwnerAvatar} contentFit="cover" />
                          ) : (
                            <DefaultUserAvatar size={24} color="#0F172A" backgroundColor="#F1F5F9" style={{ marginRight: 7 }} />
                          )}
                          <Text style={styles.repostOwnerName} numberOfLines={1}>
                            {ownerName}
                          </Text>
                          {ownerVerified && (
                            <Image
                              source={require('../../assets/black-badge.png')}
                              style={styles.repostVerifiedBadge}
                              contentFit="contain"
                            />
                          )}
                        </View>

                        {/* Center Listing Photo */}
                        <Image
                          source={{ uri: mediaUri }}
                          style={styles.repostCardImage}
                          contentFit="cover"
                        />

                        {/* Bottom White Boundary: Owner + Listing Title & Price */}
                        <View style={styles.repostCardFooter}>
                          <Text style={styles.repostCardCaption} numberOfLines={2}>
                            <Text style={styles.repostCardCaptionOwner}>{ownerName}  </Text>
                            {linkedListing.title || 'Listing'} · {formatTzs(linkedListing.price_tzs || linkedListing.price)}
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.repostMinimalWrap}>
                        <Image
                          source={{ uri: mediaUri }}
                          style={styles.repostMinimalImage}
                          contentFit="cover"
                        />
                        <Text style={styles.repostMinimalHandle} numberOfLines={1}>
                          {ownerHandle}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })()}

            {/* DRAGGABLE TEXT & MOTION STICKER CANVAS */}
            <StoryOverlayCanvas
              overlays={overlays}
              editable={!isEditingCaption && !showStickerSheet && !showMusicPicker && !showProductPicker}
              paused={
                showMusicPicker ||
                showProductPicker ||
                showDiscardDialog ||
                showStickerSheet ||
                isEditingCaption ||
                isPublishing
              }
              onChangeOverlay={(updated) => {
                setOverlays((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
              }}
              onDeleteOverlay={(id) => {
                setOverlays((prev) => prev.filter((o) => o.id !== id));
              }}
              onTapText={(item) => openEditTextComposer(item)}
              onDraggingChange={setIsDraggingOverlay}
            />

            {/* Subtle Top & Bottom Gradients for crisp button legibility */}
            {!isDraggingOverlay && !isEditingCaption && (
              <>
                <LinearGradient
                  colors={['rgba(0,0,0,0.6)', 'transparent']}
                  style={[styles.topGradient, { height: Math.max(insets.top, 44) + 74 }]}
                  pointerEvents="none"
                />
                <LinearGradient
                  colors={['transparent', 'rgba(0,0,0,0.75)']}
                  style={[styles.bottomGradient, { height: Math.max(insets.bottom, 24) + 140 }]}
                  pointerEvents="none"
                />
              </>
            )}

            {/* TOP BAR: Back/Discard + Top-Right 4 Tools (Aa, Stickers, Music, Tag) */}
            {!isDraggingOverlay && !isEditingCaption && (
              <View style={[styles.studioTopBar, { top: Math.max(insets.top, 42) }]}>
                <TouchableOpacity
                  style={styles.circleIconBtn}
                  onPress={handleRequestExit}
                  activeOpacity={0.8}
                >
                  <Ionicons name={repostMode ? 'close' : 'chevron-back'} size={24} color="#FFFFFF" />
                </TouchableOpacity>

                <View style={styles.studioToolsRow}>
                  {/* Tool 1: Text (Aa) */}
                  <TouchableOpacity
                    style={[
                      styles.circleIconBtn,
                      overlays.some((o) => o.kind === 'text') && styles.circleIconBtnActive,
                    ]}
                    onPress={openNewTextComposer}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.toolAaText,
                        overlays.some((o) => o.kind === 'text') && styles.toolAaTextActive,
                      ]}
                    >
                      Aa
                    </Text>
                  </TouchableOpacity>

                  {/* Tool 2: Motion Stickers (right below Text) */}
                  <TouchableOpacity
                    style={[
                      styles.circleIconBtn,
                      (showStickerSheet || overlays.some((o) => o.kind === 'sticker')) &&
                        styles.circleIconBtnActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setIsEditingCaption(false);
                      setShowStickerSheet(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="happy-outline"
                      size={21}
                      color={
                        showStickerSheet || overlays.some((o) => o.kind === 'sticker')
                          ? '#0F172A'
                          : '#FFFFFF'
                      }
                    />
                  </TouchableOpacity>

                  {/* Tool 3: Music Picker */}
                  <TouchableOpacity
                    style={[styles.circleIconBtn, musicTrack && styles.circleIconBtnActive]}
                    onPress={() => {
                      triggerHaptic();
                      setIsEditingCaption(false);
                      setShowStickerSheet(false);
                      setShowMusicPicker(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="musical-notes"
                      size={20}
                      color={musicTrack ? '#0F172A' : '#FFFFFF'}
                    />
                  </TouchableOpacity>

                  {/* Tool 4: Tag Product */}
                  <TouchableOpacity
                    style={[styles.circleIconBtn, linkedListing && styles.circleIconBtnActive]}
                    onPress={() => {
                      triggerHaptic();
                      setIsEditingCaption(false);
                      setShowStickerSheet(false);
                      setShowProductPicker(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="bag-handle-outline"
                      size={20}
                      color={linkedListing ? '#0F172A' : '#FFFFFF'}
                    />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* COMPACT FIXED-WIDTH MARQUEE MUSIC PILL (Top Center) */}
            {musicTrack && !isDraggingOverlay && !isEditingCaption && (
              <View
                style={[styles.musicBadgeWrap, { top: Math.max(insets.top, 42) + 3 }]}
                pointerEvents="box-none"
              >
                <StoryMusicPill
                  track={musicTrack}
                  maxWidth={Math.min(198, SCREEN_WIDTH - 150)}
                  onPress={() => setShowMusicPicker(true)}
                  onRemove={() => {
                    triggerHaptic();
                    setMusicTrack(null);
                  }}
                />
              </View>
            )}

            {/* INSTAGRAM-STYLE TEXT COMPOSER OVERLAY (Fonts, Colors, Backgrounds, Size Slider) */}
            {isEditingCaption && (() => {
              const previewAppearance = getStoryTextAppearance({
                fontId: draftFontId,
                color: draftColor,
                bgStyle: draftBgStyle,
                align: draftAlign,
                fontSize: draftFontSize,
              });
              const sizeRatio = (draftFontSize - 18) / (42 - 18);

              return (
                <View
                  style={[
                    styles.textEditorBackdrop,
                    {
                      paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 16),
                      paddingBottom:
                        effectiveEditorKeyboardPad > 0
                          ? effectiveEditorKeyboardPad + 8
                          : Math.max(insets.bottom, 16),
                    },
                  ]}
                  onLayout={(e) => {
                    const nextH = e.nativeEvent.layout.height;
                    setEditorLayoutHeight(nextH);
                    if (keyboardHeight === 0 && nextH > 0) {
                      editorBaseHeightRef.current = nextH;
                    }
                  }}
                >
                  {/* Band 1: Top Bar (Close, Style Controls, Done) */}
                  <View style={styles.textEditorTopBar}>
                    <TouchableOpacity
                      style={styles.textToolChipBtn}
                      onPress={() => {
                        triggerHaptic();
                        Keyboard.dismiss();
                        setEditingTextId(null);
                        setDraftText('');
                        setIsEditingCaption(false);
                      }}
                      activeOpacity={0.8}
                      accessibilityLabel="Cancel text"
                    >
                      <Ionicons name="close" size={20} color="#FFFFFF" />
                    </TouchableOpacity>

                    <View style={styles.textEditorCenterTools}>
                      <TouchableOpacity
                        style={styles.textToolChipBtn}
                        onPress={cycleDraftBgStyle}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.textToolChipLabel}>
                          {draftBgStyle === 'none'
                            ? 'A'
                            : draftBgStyle === 'solid'
                            ? 'A■'
                            : draftBgStyle === 'invert'
                            ? 'A□'
                            : 'A▫'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.textToolChipBtn}
                        onPress={cycleDraftAlign}
                        activeOpacity={0.8}
                      >
                        <Ionicons
                          name={
                            draftAlign === 'left'
                              ? 'reorder-three-outline'
                              : draftAlign === 'right'
                              ? 'menu-outline'
                              : 'reorder-two-outline'
                          }
                          size={20}
                          color="#FFFFFF"
                        />
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                      style={styles.textEditorDoneBtn}
                      onPress={handleCommitTextDraft}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.textEditorDoneText}>Done</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Band 2: Workspace (Size Slider + Centered Live Input) */}
                  <View style={styles.textEditorWorkspace}>
                    <View
                      style={styles.sizeSliderWrap}
                      {...fontSizePanResponder.panHandlers}
                    >
                      <View style={styles.sizeSliderTrack}>
                        <View
                          style={[
                            styles.sizeSliderFill,
                            { height: `${Math.round(sizeRatio * 100)}%` },
                          ]}
                        />
                        <View
                          style={[
                            styles.sizeSliderThumb,
                            {
                              bottom: `${Math.max(
                                0,
                                Math.min(90, Math.round(sizeRatio * 86))
                              )}%`,
                            },
                          ]}
                        />
                      </View>
                    </View>

                    <ScrollView
                      style={{ flex: 1 }}
                      contentContainerStyle={styles.textInputCenterArea}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                    >
                      <View style={previewAppearance.boxStyle}>
                        <TextInput
                          style={[
                            previewAppearance.textStyle,
                            styles.liveStyledInput,
                            { minWidth: 120 },
                          ]}
                          placeholder="Type something..."
                          placeholderTextColor="rgba(255,255,255,0.5)"
                          value={draftText}
                          onChangeText={setDraftText}
                          multiline
                          maxLength={140}
                          autoFocus
                          autoCapitalize={
                            previewAppearance.uppercase ? 'characters' : 'sentences'
                          }
                        />
                      </View>
                    </ScrollView>
                  </View>

                  {/* Band 3: Bottom Toolbar Above Keyboard (Fonts + Color Swatches) */}
                  <View style={styles.textEditorBottomBar}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.fontPresetsRow}
                    >
                      {STORY_FONT_PRESETS.map((preset) => {
                        const active = draftFontId === preset.id;
                        return (
                          <TouchableOpacity
                            key={preset.id}
                            style={[styles.fontPresetPill, active && styles.fontPresetPillActive]}
                            onPress={() => {
                              triggerHaptic();
                              setDraftFontId(preset.id);
                            }}
                            activeOpacity={0.82}
                          >
                            <Text
                              style={[
                                styles.fontPresetText,
                                {
                                  fontFamily: preset.fontFamily,
                                  fontStyle: preset.fontStyle || 'normal',
                                  fontWeight: preset.fontWeight,
                                },
                                active && styles.fontPresetTextActive,
                              ]}
                            >
                              {preset.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.colorSwatchesRow}
                    >
                      {STORY_TEXT_COLORS.map((swatch) => {
                        const active = draftColor === swatch;
                        return (
                          <TouchableOpacity
                            key={swatch}
                            style={[
                              styles.colorSwatchCircle,
                              { backgroundColor: swatch },
                              active && styles.colorSwatchCircleActive,
                            ]}
                            onPress={() => {
                              triggerHaptic();
                              setDraftColor(swatch);
                            }}
                            activeOpacity={0.82}
                          />
                        );
                      })}
                    </ScrollView>
                  </View>
                </View>
              );
            })()}

            {/* BOTTOM BAR: Optional Tagged Product Preview + Clean White Circular Arrow */}
            {!isDraggingOverlay && !isEditingCaption && (
              <View style={[styles.studioBottomBar, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                {linkedListing && !repostMode && (
                  <View style={styles.taggedProductCard}>
                    <Image
                      source={{
                        uri:
                          Array.isArray(linkedListing.images) && linkedListing.images[0]
                            ? linkedListing.images[0]
                            : linkedListing.image_url,
                      }}
                      style={styles.taggedProductThumb}
                      contentFit="cover"
                    />
                    <View style={styles.taggedProductInfo}>
                      <Text style={styles.taggedProductLabel}>TAGGED PRODUCT</Text>
                      <Text style={styles.taggedProductTitle} numberOfLines={1}>
                        {linkedListing.title || 'Product'}
                      </Text>
                      <Text style={styles.taggedProductPrice}>
                        {formatTzs(linkedListing.price_tzs || linkedListing.price)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.taggedProductRemoveBtn}
                      onPress={() => {
                        triggerHaptic();
                        setLinkedListing(null);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="close" size={18} color="#64748B" />
                    </TouchableOpacity>
                  </View>
                )}

                <View style={styles.shareFooterRow}>
                  <TouchableOpacity
                    style={[styles.shareArrowCircleBtn, isPublishing && { opacity: 0.7 }]}
                    onPress={handleShareStory}
                    disabled={isPublishing}
                    activeOpacity={0.86}
                    accessibilityLabel="Post story"
                  >
                    {isPublishing ? (
                      <ActivityIndicator size="small" color="#0F172A" />
                    ) : (
                      <Ionicons name="arrow-forward" size={23} color="#0F172A" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ANIMATED MOTION STICKER SHEET */}
            <StoryStickerSheet
              visible={showStickerSheet}
              sellerLocation={currentSeller?.location}
              onClose={() => setShowStickerSheet(false)}
              onSelectSticker={(stickerPayload) => {
                const newSticker: StoryOverlayItem = {
                  ...stickerPayload,
                  id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  kind: 'sticker',
                  x: 0.5,
                  y: 0.45,
                  scale: 1,
                };
                setOverlays((prev) => [...prev, newSticker]);
              }}
            />

            {/* INLINE PRODUCT TAG PICKER SHEET */}
            {showProductPicker && (
              <View style={styles.sheetBackdrop}>
                <TouchableOpacity
                  style={StyleSheet.absoluteFill}
                  activeOpacity={1}
                  onPress={() => setShowProductPicker(false)}
                />
                <View style={[styles.sheetContainer, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                  <View style={styles.sheetHandle} />
                  <View style={styles.sheetHeader}>
                    <Text style={styles.sheetTitle}>Tag a Product</Text>
                    <TouchableOpacity onPress={() => setShowProductPicker(false)}>
                      <Ionicons name="close" size={22} color="#0F172A" />
                    </TouchableOpacity>
                  </View>

                  {sellerListings.length === 0 ? (
                    <View style={styles.sheetEmpty}>
                      <Ionicons name="bag-handle-outline" size={34} color="#94A3B8" />
                      <Text style={styles.sheetEmptyTitle}>No listings to tag yet</Text>
                      <Text style={styles.sheetEmptySub}>
                        Post a product first and you can link it directly inside your stories.
                      </Text>
                    </View>
                  ) : (
                    <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false}>
                      {sellerListings.map((item) => {
                        const isSelected = linkedListing?.id === item.id;
                        const thumb =
                          Array.isArray(item.images) && item.images[0]
                            ? item.images[0]
                            : item.image_url;
                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[styles.sheetProductRow, isSelected && styles.sheetProductRowSelected]}
                            onPress={() => {
                              triggerHaptic();
                              setLinkedListing(isSelected ? null : item);
                              setShowProductPicker(false);
                            }}
                            activeOpacity={0.8}
                          >
                            <Image source={{ uri: thumb }} style={styles.sheetProductThumb} contentFit="cover" />
                            <View style={styles.sheetProductMeta}>
                              <Text style={styles.sheetProductTitle} numberOfLines={1}>
                                {item.title || 'Product Item'}
                              </Text>
                              <Text style={styles.sheetProductPrice}>
                                {formatTzs(item.price_tzs || item.price)}
                              </Text>
                            </View>
                            <Ionicons
                              name={isSelected ? 'checkmark-circle' : 'add-circle-outline'}
                              size={22}
                              color={isSelected ? '#000000' : '#94A3B8'}
                            />
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              </View>
            )}

            {/* REUSED EXISTING MUSIC PICKER MODAL */}
            <MusicPickerModal
              visible={showMusicPicker}
              onClose={() => setShowMusicPicker(false)}
              selectedTrack={musicTrack}
              onSelectTrack={(track) => {
                setMusicTrack(track);
                setShowMusicPicker(false);
              }}
              heroImageUri={mediaUri}
            />
          </View>

        <CenteredConfirmDialog
          inline={true}
          visible={showDiscardDialog}
          title="Discard story?"
          message="If you go back now, your story and edits will be lost."
          iconName="trash-outline"
          iconColor="#EF4444"
          cancelText="Cancel"
          confirmText="Discard"
          isDestructive={true}
          onCancel={() => setShowDiscardDialog(false)}
          onConfirm={handleConfirmDiscard}
        />
      </View>
  );

  if (inline) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: '#000000',
          zIndex: 300,
        }}
      >
        <StatusBar style="light" />
        {content}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleRequestExit}
    >
      <StatusBar style="light" />
      {content}
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  repostAmbientScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
  },
  repostCardCenterWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    zIndex: 12,
  },
  repostFramedCard: {
    width: Math.min(SCREEN_WIDTH * 0.84, 340),
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 14,
  },
  repostCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  repostOwnerAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    marginRight: 8,
  },
  repostOwnerAvatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  repostOwnerAvatarLetter: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  repostOwnerName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    flexShrink: 1,
  },
  repostVerifiedBadge: {
    width: 14,
    height: 14,
    marginLeft: 4,
  },
  repostCardImage: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#0F172A',
  },
  repostCardFooter: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
  },
  repostCardCaption: {
    fontSize: 13,
    lineHeight: 18,
    color: '#1E293B',
  },
  repostCardCaptionOwner: {
    fontWeight: '800',
    color: '#0F172A',
  },
  repostMinimalWrap: {
    width: Math.min(SCREEN_WIDTH * 0.84, 340),
  },
  repostMinimalImage: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    backgroundColor: '#0F172A',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
  },
  repostMinimalHandle: {
    marginTop: 10,
    marginLeft: 4,
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  studioContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  canvasImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  studioTopBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  studioToolsRow: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  circleIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleIconBtnActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  toolAaText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  toolAaTextActive: {
    color: '#0F172A',
  },
  musicBadgeWrap: {
    position: 'absolute',
    left: 70,
    right: 70,
    alignItems: 'center',
    zIndex: 22,
  },
  textEditorBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    justifyContent: 'space-between',
    zIndex: 35,
  },
  textEditorTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 6,
    zIndex: 40,
  },
  textEditorCenterTools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  textToolChipBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textToolChipLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  textEditorDoneBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 20,
  },
  textEditorDoneText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  textEditorWorkspace: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  sizeSliderWrap: {
    position: 'absolute',
    left: 10,
    top: 0,
    bottom: 0,
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  sizeSliderTrack: {
    width: 4,
    height: 136,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sizeSliderFill: {
    width: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  sizeSliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
  },
  textInputCenterArea: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 48,
    paddingRight: 28,
    paddingVertical: 12,
  },
  liveStyledInput: {
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  textEditorBottomBar: {
    paddingTop: 8,
    paddingBottom: 4,
    gap: 10,
  },
  fontPresetsRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  fontPresetPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  fontPresetPillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  fontPresetText: {
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  fontPresetTextActive: {
    color: '#0F172A',
  },
  colorSwatchesRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 10,
    alignItems: 'center',
  },
  colorSwatchCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.7)',
  },
  colorSwatchCircleActive: {
    transform: [{ scale: 1.18 }],
    borderColor: '#FFFFFF',
    borderWidth: 3,
  },
  studioBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    gap: 12,
    zIndex: 20,
  },
  taggedProductCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 14,
    padding: 8,
    gap: 10,
  },
  taggedProductThumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  taggedProductInfo: {
    flex: 1,
  },
  taggedProductLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.6,
  },
  taggedProductTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  taggedProductPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  taggedProductRemoveBtn: {
    padding: 6,
  },
  shareFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  shareArrowCircleBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
    zIndex: 40,
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '65%',
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  sheetList: {
    maxHeight: 360,
  },
  sheetProductRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: '#F8FAFC',
    gap: 12,
  },
  sheetProductRowSelected: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  sheetProductThumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  sheetProductMeta: {
    flex: 1,
  },
  sheetProductTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 2,
  },
  sheetProductPrice: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748B',
  },
  sheetEmpty: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
  },
  sheetEmptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 10,
    marginBottom: 4,
  },
  sheetEmptySub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
});
